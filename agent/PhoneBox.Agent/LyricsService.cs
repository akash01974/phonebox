using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace PhoneBox.Agent;

/// <summary>What the Synced lyrics widget shows for the track playing now.</summary>
/// <param name="Status">ok, notfound, idle (nothing playing), off (the asking widget's lookup is turned off) or error.</param>
/// <param name="Synced">LRC text ("[mm:ss.xx] line") when LRCLIB has timed lyrics; the phone follows the position with it.</param>
public sealed record LyricsResult(string Status, string? Title = null, string? Artist = null, string? Synced = null,
    string? Plain = null, bool Instrumental = false, string? Source = null,
    string? Yrc = null, string? Romanized = null, string? Translated = null);

/// <summary>
/// Lyrics from LRCLIB (https://lrclib.net), a free and open lyrics database that needs no account or key. The agent asks
/// it, not the phone, and only for a Synced lyrics widget on an enabled page whose "Look up lyrics on LRCLIB" is turned on
/// (off by default, per widget); it
/// sends the title, artist, album and length of the track playing now, nothing else. Answers are kept in memory only
/// (a found track for 6 hours, a miss for 30 minutes, at most <see cref="CacheSize"/> songs), so a song is looked up
/// once however often the phones ask. After a failure no request goes to LRCLIB for a while, longer after each failure
/// in a row (from <see cref="FirstBackoffMs"/> to <see cref="MaxBackoffMs"/>), or as long as its Retry-After asks.
/// </summary>
public sealed partial class LyricsService : IDisposable
{
    public const string Host = "https://lrclib.net";
    internal const int CacheSize = 100;
    internal const long FirstBackoffMs = 60_000, MaxBackoffMs = 30 * 60_000;

    private readonly ConfigStore _config;
    private readonly ILogger<LyricsService> _log;
    private readonly HttpClient _http;
    private readonly Func<long> _clock;
    private readonly Lock _gate = new();
    private readonly Dictionary<string, (LyricsResult Result, long Until)> _cache = [];
    private readonly Dictionary<string, Task<LyricsResult>> _pending = []; // the lookup under way per song, under _gate
    private int _failures;   // failed lookups in a row
    private long _quietUntil; // no request to LRCLIB before this (clock ms), after a failure

    public LyricsService(ConfigStore config, ILogger<LyricsService> log, HttpMessageHandler? handler = null, Func<long>? clock = null)
    {
        _config = config;
        _log = log;
        _clock = clock ?? (() => Environment.TickCount64);
        _http = new HttpClient(handler ?? new SocketsHttpHandler
        {
            PooledConnectionLifetime = TimeSpan.FromMinutes(10), AllowAutoRedirect = false,
            // a search answer is mostly lyrics text: compressed, it is about a tenth of the size
            AutomaticDecompression = DecompressionMethods.All,
        })
        {
            BaseAddress = new Uri(Host),
            Timeout = TimeSpan.FromSeconds(10),
            MaxResponseContentBufferSize = 2 * 1024 * 1024, // a song's lyrics are a few KB; a search answer is a short list
        };
        // LRCLIB asks clients to say who they are
        _http.DefaultRequestHeaders.UserAgent.ParseAdd($"PhoneBox/{AppPaths.Version} (+https://github.com/ersinkoc/phonebox)");
    }

    private (bool Allowed, bool ExtraSources) CallerPolicy(string? deviceId, string? widget, string? type)
    {
        if (PanelWidgets.Find(_config.Get(), deviceId, widget, "lyrics")?.Bool("lookup") == true)
            return (true, false);
        var spicy = PanelWidgets.Find(_config.Get(), deviceId, widget, "spicy-lyrics");
        if (spicy is not null)
            return (spicy.Bool("lookup") != false, true);
        // Unsaved Spicy Lyrics widget in Live Preview (before the user clicks Save).
        if (string.Equals(type, "spicy-lyrics", StringComparison.OrdinalIgnoreCase))
            return (true, true);
        return (false, false);
    }

    /// <summary>
    /// The lookup is per widget and off by default: <paramref name="widget"/> ("pageId/widgetId", or "pageId/stackId:cardId"
    /// for a Smart Stack card) must be a Synced lyrics widget on an enabled page this phone shows, with "Look up lyrics on
    /// LRCLIB" explicitly turned on. Another widget's option does not count.
    /// </summary>
    public bool Wanted(string? deviceId, string? widget, string? type = null) =>
        CallerPolicy(deviceId, widget, type).Allowed;

    private static string CacheKey(string artist, string title, string album, int seconds, bool extraSources) =>
        string.Join('\n', artist, title, album, seconds, extraSources ? "1" : "0").ToLowerInvariant();

    /// <summary>The lyrics of the track playing now (or paused), as the asking widget shows them.</summary>
    public async Task<LyricsResult> ForAsync(MediaSnapshot? media, string? deviceId, string? widget, CancellationToken ct, string? type = null)
    {
        var (allowed, extraSources) = CallerPolicy(deviceId, widget, type);
        if (!allowed) return new LyricsResult("off");
        if (media is null || string.IsNullOrWhiteSpace(media.Title)) return new LyricsResult("idle");
        // Apple Music for Windows puts the album after the artist ("Glocky — Northside Melodies") and leaves the album empty:
        // split before the title is cleaned (which compares the artist with the title), and keep the whole field as one
        // more search, for an artist whose own name has such a dash
        var album = media.Album?.Trim() ?? "";
        var rawArtist = media.Artist;
        string? combined = null;
        if (album.Length == 0 && SplitArtistAlbum((rawArtist ?? "").Trim()) is { } split)
        {
            combined = rawArtist!.Trim();
            (rawArtist, album) = split;
        }
        var (title, artist) = CleanQuery(media.Title, rawArtist);
        if (title.Length == 0) return new LyricsResult("idle");
        var seconds = media.DurMs > 0 ? (int)Math.Round(media.DurMs / 1000.0) : 0;
        var key = KeyOf(title, artist, album, seconds, combined, extraSources);
        Task<LyricsResult> task;
        lock (_gate)
        {
            var now = _clock();
            Prune(now); // an answer that expired goes now, even when this one comes from the cache
            if (_cache.TryGetValue(key, out var hit) && hit.Until > now) return hit.Result with { Title = title, Artist = artist };
            // one request per song, however many phones or widgets ask at once: the lookup is started under the lock, so
            // only one caller starts it and the others wait for that one. A finished lookup that is still listed has had
            // its answer cached (LookUp caches before it completes), and that answer has expired since: start a new one.
            if (!_pending.TryGetValue(key, out var running) || running.IsCompleted)
            {
                running = Task.Run(() => LookUp(title, artist, album, seconds, extraSources, combined));
                _pending[key] = running;
                // forgotten once it is done (only this lookup: a newer one for the same song stays)
                _ = running.ContinueWith(done =>
                {
                    lock (_gate)
                        if (_pending.TryGetValue(key, out var listed) && listed == done) _pending.Remove(key);
                }, TaskScheduler.Default);
            }
            task = running;
        }
        // a phone that gives up stops waiting; the lookup itself is not cancelled, the others still get it
        var result = await task.WaitAsync(ct);
        return result with { Title = title, Artist = artist };
    }

    private async Task<LyricsResult> LookUp(string title, string artist, string album, int seconds, bool extraSources, string? combined = null)
    {
        LyricsResult result;
        long keep;
        // LRCLIB failed a moment ago: no request until the back-off is over; the song is asked again after it
        if (PausedFor() is > 0 and var quiet) return Remember(title, artist, album, seconds, extraSources, new LyricsResult("error"), quiet, combined);
        try
        {
            result = await Fetch(title, artist, album, seconds, extraSources, combined);
            keep = result.Status switch { "ok" => 6 * 3600_000L, "off" => 0, _ => 30 * 60_000L };
            lock (_gate) _failures = 0;
        }
        catch (LrclibPausedException paused)
        {
            // another lookup failed while this one was under way: wait for the same back-off, without counting a failure
            result = new LyricsResult("error");
            keep = paused.LeftMs;
        }
        catch (Exception ex)
        {
            // a warning, so agent.log says why (the back-off below keeps it rare); no track names in it
            _log.LogWarning("lyrics: LRCLIB lookup failed: {Msg} ({Cause})", ex.Message, ex.GetBaseException().Message);
            result = new LyricsResult("error");
            lock (_gate)
            {
                // 1, 2, 4… minutes after failures in a row, at most 30; longer when LRCLIB's Retry-After asks for it
                _failures = Math.Min(_failures + 1, 16);
                keep = Math.Min(FirstBackoffMs << (_failures - 1), MaxBackoffMs);
                if (ex is LrclibRefusedException { RetryAfter: { } wait }) keep = Math.Max((long)wait.TotalMilliseconds, keep);
                // two lookups failing at once: the longer wait (an earlier Retry-After, say) stands
                _quietUntil = Math.Max(_quietUntil, _clock() + keep);
            }
        }
        return Remember(title, artist, album, seconds, extraSources, result, keep, combined);
    }

    /// <summary>How many answers are held now (tests: expired ones are dropped).</summary>
    internal int CachedSongs
    {
        get { lock (_gate) return _cache.Count; }
    }

    /// <summary>How long LRCLIB is still left alone after a failure (ms), or 0.</summary>
    private long PausedFor()
    {
        lock (_gate) return Math.Max(0, _quietUntil - _clock());
    }

    /// <summary>Drops the answers that are no longer valid (call with <see cref="_gate"/> held).</summary>
    private void Prune(long now)
    {
        foreach (var gone in _cache.Where(kv => kv.Value.Until <= now).Select(kv => kv.Key).ToList()) _cache.Remove(gone);
    }

    /// <summary>
    /// Keeps an answer for <paramref name="keep"/> ms, at most <see cref="CacheSize"/> songs. Expired answers are dropped
    /// whenever lyrics are asked for (and here), so memory holds only answers that would still be used.
    /// </summary>
    // the whole artist field (when it was split) belongs to the key: it is one more search, so a lookup without it is another
    private static string KeyOf(string title, string artist, string album, int seconds, string? combined, bool extraSources) =>
        string.Join('\n', artist, title, album, seconds, combined ?? "", extraSources ? "1" : "0").ToLowerInvariant();

    private LyricsResult Remember(string title, string artist, string album, int seconds, bool extraSources, LyricsResult result, long keep, string? combined = null)
    {
        var key = KeyOf(title, artist, album, seconds, combined, extraSources);
        lock (_gate)
        {
            var now = _clock();
            Prune(now);
            if (_cache.Count >= CacheSize && !_cache.ContainsKey(key))
                foreach (var old in _cache.OrderBy(kv => kv.Value.Until).Take(_cache.Count - CacheSize + 1).Select(kv => kv.Key).ToList())
                    _cache.Remove(old);
            _cache[key] = (result, now + keep);
        }
        return result;
    }

    private async Task<LyricsResult> Fetch(string title, string artist, string album, int seconds, bool extraSources, string? combined = null)
    {
        LyricsResult? exactFallback = null;
        // the exact match first (it needs the album and the length), then a search by title and artist
        if (album.Length > 0 && seconds is > 0 and <= 3600 && artist.Length > 0)
        {
            var url = $"/api/get?track_name={Uri.EscapeDataString(title)}&artist_name={Uri.EscapeDataString(artist)}"
                + $"&album_name={Uri.EscapeDataString(album)}&duration={seconds}";
            // an exact lookup that times out, loses the connection or meets a server error goes on to the search; a
            // refusal that asks to slow down (429, or any Retry-After) still stops here
            try
            {
                // the status line and the headers decide before the body is read: a body that breaks off after a 429
                // must not turn the refusal into a failure that goes on to the search
                using var cts = new CancellationTokenSource(_http.Timeout);
                using var res = await _http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, cts.Token);
                // the header itself counts, whatever the status: a Retry-After of 0 or a past date is still a request to
                // slow down; other answers below 500 are refusals too, except 404 (not in the database: search instead)
                if (!res.IsSuccessStatusCode
                    && (res.Headers.RetryAfter is not null || ((int)res.StatusCode < 500 && res.StatusCode != HttpStatusCode.NotFound)))
                    throw Refused(res);
                if (res.IsSuccessStatusCode)
                {
                    await res.Content.LoadIntoBufferAsync(_http.MaxResponseContentBufferSize, cts.Token);
                    using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(cts.Token));
                    if (FromEntry(doc.RootElement) is { } exact)
                    {
                        if (!exact.Instrumental && (!string.IsNullOrEmpty(exact.Synced) || !string.IsNullOrEmpty(exact.Plain)))
                        {
                            if (extraSources && !string.IsNullOrEmpty(exact.Synced) && !exact.Synced.Contains('<'))
                            {
                                var neExact = await FetchNetEaseAsync(title, artist, seconds);
                                if (!string.IsNullOrEmpty(neExact?.Yrc)) return neExact;
                            }
                            if (!string.IsNullOrEmpty(exact.Synced) || !extraSources)
                                return exact with { Source = "LRCLIB" };
                        }
                        exactFallback = exact;
                    }
                }
                else if (res.StatusCode != HttpStatusCode.NotFound)
                    _log.LogInformation("lyrics: exact lookup failed ({Msg}), trying the search", Refused(res).Message);
            }
            catch (Exception ex) when (ex is OperationCanceledException or HttpRequestException and not LrclibRefusedException)
            {
                _log.LogInformation("lyrics: exact lookup failed ({Msg}), trying the search", ex.GetBaseException().Message);
            }
        }
        // The searches, widest first: as the player named the track, then with the extra artists and the bracketed
        // extras dropped. A player often carries a translation in brackets or a version note ("(10 years after Ver.)")
        // in the title and several artists in one string; LRCLIB matches the track name as a whole, so such a title
        // finds nothing even when the song is there. An ordinary title has one query here, as before.
        // With an artist field that was split ("Artist — Album"), the whole field's searches come first, then the split artist's.
        LyricsResult? lrclib = null;
        foreach (var (queryTitle, queryArtist) in combined is null ? Queries(title, artist) : Queries(title, combined).Concat(Queries(title, artist)).Distinct())
        {
            // a failure of another lookup may have started a back-off meanwhile: no further request during it
            if (PausedFor() is > 0 and var left) throw new LrclibPausedException(left);
            // no widget wants lyrics any more (its option was turned off while the exact lookup ran): no further request
            if (!extraSources && !_config.Get().Widgets(enabledPagesOnly: true).Any(w => w.Type == "lyrics" && w.Bool("lookup") == true))
                return new LyricsResult("off");
            var search = $"/api/search?track_name={Uri.EscapeDataString(queryTitle)}"
                + (queryArtist.Length > 0 ? $"&artist_name={Uri.EscapeDataString(queryArtist)}" : "");
            using var res = await _http.GetAsync(search);
            if (!res.IsSuccessStatusCode) throw Refused(res);
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
            if (Best(doc.RootElement, seconds, queryTitle, queryArtist) is { } hit)
            {
                lrclib = hit;
                break;
            }
        }

        if (lrclib is { Instrumental: false } && !string.IsNullOrEmpty(lrclib.Synced))
        {
            // For spicy-lyrics, upgrade line-only LRCLIB results with NetEase YRC word-level timing if available.
            if (extraSources && !lrclib.Synced.Contains('<'))
            {
                var ne = await FetchNetEaseAsync(title, artist, seconds);
                if (!string.IsNullOrEmpty(ne?.Yrc)) return ne;
            }
            return lrclib with { Source = "LRCLIB" };
        }

        if (extraSources)
        {
            var netease = await FetchNetEaseAsync(title, artist, seconds);
            if (netease is not null && (!string.IsNullOrEmpty(netease.Yrc) || !string.IsNullOrEmpty(netease.Synced)))
                return netease;
            if (lrclib is { Instrumental: false } && !string.IsNullOrEmpty(lrclib.Plain))
                return lrclib with { Source = "LRCLIB" };
            if (exactFallback is { Instrumental: false } && !string.IsNullOrEmpty(exactFallback.Plain))
                return exactFallback with { Source = "LRCLIB" };
            if (netease is not null)
                return netease;
            if (await FetchLyricsOvhAsync(title, artist) is { } ovh)
                return ovh;
        }
        else if (lrclib is not null)
        {
            return lrclib;
        }

        return exactFallback ?? new LyricsResult("notfound");
    }

    /// <summary>
    /// The searches to try for one track, widest first: as the player named it, then with the extra artists dropped
    /// (a string like "A (…)/B (…)" names them together), then with the bracketed extras of the title dropped too
    /// ("(Chinese title)", "(10 years after Ver.)"). Duplicates are left out, so an ordinary title costs one search.
    /// </summary>
    internal static IEnumerable<(string Title, string Artist)> Queries(string title, string artist)
    {
        var first = FirstArtist(artist);
        var bare = WithoutTrailingGroups(title);
        // a title and artist as they are: one query, as before
        if (bare == title && first == artist) return [(title, artist)];
        var candidates = new List<(string Title, string Artist)> { (title, artist) };
        if (first != artist) candidates.Add((title, first));
        if (bare != title)
        {
            candidates.Add((bare, artist));
            if (first != artist) candidates.Add((bare, first));
        }
        // the title alone, tried last when the artist-filtered searches above found nothing
        candidates.Add((bare, ""));
        return candidates.Distinct();
    }

    /// <summary>
    /// "Artist — Album" (an em dash with a space on each side, as Apple Music for Windows reports a track with no album of its
    /// own) as its two parts; null for any other artist (#790).
    /// </summary>
    internal static (string Artist, string Album)? SplitArtistAlbum(string artist)
    {
        var at = artist.IndexOf(" \u2014 ", StringComparison.Ordinal);
        if (at <= 0) return null;
        var left = artist[..at].Trim();
        var right = artist[(at + 3)..].Trim();
        return left.Length > 0 && right.Length > 0 ? (left, right) : null;
    }

    internal static string FirstArtist(string artist)
    {
        var a = artist.Trim();
        var cut = a.IndexOfAny(['/', '、', '&', ';', '；', ',']);
        if (cut > 0) a = a[..cut].Trim();
        return TrailingGroup().Replace(a, "").Trim();
    }

    /// <summary>A title without the bracketed notes at its end: "(Chinese title)", "[Live]", "(10 years after Ver.)".</summary>
    internal static string WithoutTrailingGroups(string title)
    {
        var t = title.Trim();
        while (true)
        {
            var shorter = TrailingGroup().Replace(t, "").Trim();
            if (shorter == t || shorter.Length == 0) return t;
            t = shorter;
        }
    }

    private async Task<LyricsResult?> FetchNetEaseAsync(string title, string artist, int seconds)
    {
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(6));
            var q = string.IsNullOrWhiteSpace(artist) ? title : $"{title} {artist}";
            using var req = new HttpRequestMessage(HttpMethod.Post, "https://music.163.com/api/search/get/web")
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["s"] = q,
                    ["type"] = "1",
                    ["limit"] = "8",
                    ["offset"] = "0",
                }),
            };
            req.Headers.TryAddWithoutValidation("Referer", "https://music.163.com/");
            using var res = await _http.SendAsync(req, cts.Token);
            if (!res.IsSuccessStatusCode) return null;

            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(cts.Token));
            if (!doc.RootElement.TryGetProperty("result", out var result) ||
                !result.TryGetProperty("songs", out var songs) ||
                songs.ValueKind != JsonValueKind.Array)
                return null;

            long bestId = 0;
            int bestMatch = -1;
            double bestDiff = double.MaxValue;
            foreach (var song in songs.EnumerateArray())
            {
                if (!song.TryGetProperty("id", out var idEl) || !idEl.TryGetInt64(out var id)) continue;
                var durSec = song.TryGetProperty("duration", out var d) && d.ValueKind == JsonValueKind.Number ? d.GetDouble() / 1000.0 : 0;
                var diff = seconds > 0 && durSec > 0 ? Math.Abs(durSec - seconds) : 0;
                if (seconds > 0 && durSec > 0 && diff > 15) continue;

                var match = 0;
                var name = song.TryGetProperty("name", out var nEl) && nEl.ValueKind == JsonValueKind.String ? nEl.GetString() : null;
                if (!string.IsNullOrEmpty(name))
                {
                    if (string.Equals(name, title, StringComparison.OrdinalIgnoreCase)) match += 4;
                    else if (name.Contains(title, StringComparison.OrdinalIgnoreCase)) match += 2;
                }
                if (!string.IsNullOrEmpty(artist) && song.TryGetProperty("artists", out var arEl) && arEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var ar in arEl.EnumerateArray())
                    {
                        var arName = ar.TryGetProperty("name", out var an) && an.ValueKind == JsonValueKind.String ? an.GetString() : null;
                        if (!string.IsNullOrEmpty(arName) && (string.Equals(arName, artist, StringComparison.OrdinalIgnoreCase) || artist.Contains(arName, StringComparison.OrdinalIgnoreCase)))
                        {
                            match += 2;
                            break;
                        }
                    }
                }
                if (bestId == 0 || match > bestMatch || (match == bestMatch && diff < bestDiff))
                {
                    bestId = id;
                    bestMatch = match;
                    bestDiff = diff;
                }
            }
            if (bestId == 0) return null;

            using var lyrReq = new HttpRequestMessage(HttpMethod.Get, $"https://music.163.com/api/song/lyric?id={bestId}&lv=1&tv=-1&rv=1&yv=1");
            lyrReq.Headers.TryAddWithoutValidation("Referer", "https://music.163.com/");
            using var lyrRes = await _http.SendAsync(lyrReq, cts.Token);
            if (!lyrRes.IsSuccessStatusCode) return null;

            using var lyrDoc = JsonDocument.Parse(await lyrRes.Content.ReadAsStringAsync(cts.Token));
            var root = lyrDoc.RootElement;
            if (root.TryGetProperty("nolyric", out var noLyr) && noLyr.ValueKind == JsonValueKind.True)
                return new LyricsResult("ok", Instrumental: true, Source: "NetEase");

            static string? LyricField(JsonElement parent, string prop)
            {
                if (!parent.TryGetProperty(prop, out var container) ||
                    !container.TryGetProperty("lyric", out var el) ||
                    el.ValueKind != JsonValueKind.String)
                    return null;
                var val = el.GetString()?.Trim();
                return string.IsNullOrWhiteSpace(val) ? null : val;
            }

            var yrc = LyricField(root, "yrc");
            var lrcText = LyricField(root, "lrc");
            var roma = LyricField(root, "romalrc");
            var trans = LyricField(root, "tlyric");
            if (yrc is null && lrcText is null) return null;

            var hasTimestamps = lrcText is not null && lrcText.Contains('[') && lrcText.Contains(':');
            return new LyricsResult(
                "ok",
                Synced: hasTimestamps ? lrcText : null,
                Plain: hasTimestamps ? null : lrcText,
                Source: "NetEase",
                Yrc: yrc,
                Romanized: roma,
                Translated: trans);
        }
        catch (Exception ex)
        {
            _log.LogDebug("NetEase lyrics fallback failed: {Msg}", ex.Message);
            return null;
        }
    }

    private async Task<LyricsResult?> FetchLyricsOvhAsync(string title, string artist)
    {
        if (string.IsNullOrWhiteSpace(artist)) return null;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(6));
            var url = $"https://api.lyrics.ovh/v1/{Uri.EscapeDataString(artist)}/{Uri.EscapeDataString(title)}";
            using var res = await _http.GetAsync(new Uri(url), cts.Token);
            if (!res.IsSuccessStatusCode) return null;

            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(cts.Token));
            if (!doc.RootElement.TryGetProperty("lyrics", out var el) || el.ValueKind != JsonValueKind.String)
                return null;
            var plain = el.GetString()?.Trim();
            return string.IsNullOrWhiteSpace(plain) ? null : new LyricsResult("ok", Plain: plain, Source: "Lyrics.ovh");
        }
        catch (Exception ex)
        {
            _log.LogDebug("Lyrics.ovh fallback failed: {Msg}", ex.Message);
            return null;
        }
    }

    /// <summary>An answer that is not lyrics: its status, and how long LRCLIB asks to wait (Retry-After), if it says.</summary>
    private static LrclibRefusedException Refused(HttpResponseMessage res)
    {
        TimeSpan? wait = res.Headers.RetryAfter?.Delta;
        if (wait is null && res.Headers.RetryAfter?.Date is { } at) wait = at - DateTimeOffset.UtcNow;
        return new LrclibRefusedException((int)res.StatusCode, wait is { Ticks: > 0 } ? wait : null);
    }

    /// <summary>
    /// Of LRCLIB's search results: the same title and artist first (the search matches keywords, so "Home" also finds
    /// "Coming Home"), then timed lyrics before plain ones, then the length closest to the track's.
    /// </summary>
    internal static LyricsResult? Best(JsonElement results, int seconds, string title = "", string artist = "")
    {
        if (results.ValueKind != JsonValueKind.Array) return null;
        static string Field(JsonElement e, string name) =>
            e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? (v.GetString() ?? "").Trim() : "";
        int Same(JsonElement e) =>
            (title.Length > 0 && string.Equals(Field(e, "trackName"), title, StringComparison.OrdinalIgnoreCase) ? 2 : 0)
            + (artist.Length > 0 && string.Equals(Field(e, "artistName"), artist, StringComparison.OrdinalIgnoreCase) ? 1 : 0);
        static bool HasLatin(string? s) => !string.IsNullOrEmpty(s) && s.Any(c => (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'));
        return results.EnumerateArray()
            .Where(e => e.ValueKind == JsonValueKind.Object)
            .Select(e => (Entry: e, Result: FromEntry(e), Off: e.TryGetProperty("duration", out var d) && d.ValueKind == JsonValueKind.Number ? Math.Abs(d.GetDouble() - seconds) : 999))
            .Where(x => x.Result is not null && (seconds <= 0 || x.Off <= 5))
            .OrderByDescending(x => Same(x.Entry))
            .ThenByDescending(x => x.Result!.Synced is not null)
            .ThenByDescending(x => HasLatin(x.Result!.Synced ?? x.Result!.Plain))
            .ThenBy(x => seconds > 0 ? x.Off : 0)
            .Select(x => x.Result)
            .FirstOrDefault();
    }

    /// <summary>One LRCLIB record, or null when it holds no lyrics at all.</summary>
    internal static LyricsResult? FromEntry(JsonElement e)
    {
        if (e.ValueKind != JsonValueKind.Object) return null;
        static string? Text(JsonElement o, string name) =>
            o.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s : null;
        var instrumental = e.TryGetProperty("instrumental", out var i) && i.ValueKind == JsonValueKind.True;
        var synced = Text(e, "syncedLyrics");
        var plain = Text(e, "plainLyrics");
        if (!instrumental && synced is null && plain is null) return null;
        return new LyricsResult("ok", Synced: synced, Plain: plain, Instrumental: instrumental);
    }

    /// <summary>
    /// Title and artist as a lyrics database knows them. A video's title often carries the artist ("Artist - Song") and
    /// extras such as "(Official Video)" or "[Lyrics]", and a YouTube channel name can end in " - Topic" or "VEVO".
    /// </summary>
    internal static (string Title, string Artist) CleanQuery(string title, string? artist)
    {
        var t = Extras().Replace(title, "").Trim();
        var a = (artist ?? "").Trim();
        if (a.EndsWith(" - Topic", StringComparison.OrdinalIgnoreCase)) a = a[..^8].Trim();
        if (a.EndsWith("VEVO", StringComparison.Ordinal) && a.Length > 4) a = a[..^4].Trim();
        var dash = t.IndexOf(" - ", StringComparison.Ordinal);
        if (dash > 0)
        {
            var left = t[..dash].Trim();
            var right = t[(dash + 3)..].Trim();
            // "Artist - Song": the part that names the channel's artist (or any part, without an artist) is the artist.
            // A VEVO channel drops the spaces ("TanBionicaVEVO" for "Tan Bionica"): equal without them counts too, but
            // only equal, so "The Band" is not taken for "TheBandit".
            if (right.Length > 0 && (a.Length == 0 || left.Contains(a, StringComparison.OrdinalIgnoreCase) || a.Contains(left, StringComparison.OrdinalIgnoreCase)
                || string.Equals(Spaces().Replace(left, ""), Spaces().Replace(a, ""), StringComparison.OrdinalIgnoreCase)))
            {
                a = left;
                t = right;
            }
        }
        return (Spaces().Replace(t, " ").Trim(), Spaces().Replace(a, " ").Trim());
    }

    [GeneratedRegex(@"\s*[\(\[](?:official|lyric|lyrics|audio|video|hd|hq|4k|visualizer|visualiser|music video|clip officiel|videoclip|mv)[^\)\]]*[\)\]]", RegexOptions.IgnoreCase)]
    private static partial Regex Extras();

    /// <summary>A trailing bracketed group in either width: "(…)", "[…]", "（…）", "【…】".</summary>
    [GeneratedRegex(@"\s*(?:\([^()]*\)|\[[^\[\]]*\]|（[^（）]*）|【[^【】]*】)\s*$")]
    private static partial Regex TrailingGroup();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    public void Dispose() => _http.Dispose();
}

/// <summary>A lookup that reached a back-off started by another one (LRCLIB is left alone for <see cref="LeftMs"/>).</summary>
internal sealed class LrclibPausedException(long leftMs) : Exception("LRCLIB is paused after a failure")
{
    public long LeftMs { get; } = leftMs;
}

/// <summary>LRCLIB answered with an error status (429 when asked too often, 5xx when it is down).</summary>
public sealed class LrclibRefusedException(int status, TimeSpan? retryAfter) : HttpRequestException($"LRCLIB answered {status}")
{
    public TimeSpan? RetryAfter { get; } = retryAfter;
}
