using System.Globalization;
using System.Text.Json;

namespace PhoneBox.Agent;

/// <summary>
/// Watches Quickshell/frameshell's state files (~/.local/state/frameshell/wallpaper and theme) on Linux
/// and mirrors the active PC wallpaper, full theme palette and accent colour onto PhoneBox when Display.FollowDesktop is enabled.
/// </summary>
public sealed class DesktopSyncService(
    ConfigStore cfg,
    WallpaperStore wallpaper,
    ILogger<DesktopSyncService> log) : BackgroundService
{
    private sealed record ThemeSpec(
        string BaseTheme,
        string Accent,
        string Bg,
        string CardHex,
        string BorderHex,
        string Text,
        string Muted,
        string Dim,
        string Ok,
        string Err);

    // Exact colours from frameshell/Config.qml
    private static readonly Dictionary<string, ThemeSpec> ThemeMap = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Default"] = new("graphite", "#ffffff", "#1a1a1a", "#222222", "#313131", "#ffffff", "#8c8c8c", "#575757", "#50fa7b", "#ff6b6b"),
        ["Noir"] = new("amoled", "#ffffff", "#000000", "#060606", "#262626", "#ffffff", "#8c8c8c", "#575757", "#50fa7b", "#ff6b6b"),
        ["Catppuccin Mocha"] = new("midnight", "#89b4fa", "#1e1e2e", "#262637", "#343546", "#cdd6f4", "#8b90a9", "#585b6f", "#a6e3a1", "#f38ba8"),
        ["Mocha"] = new("midnight", "#89b4fa", "#1e1e2e", "#262637", "#343546", "#cdd6f4", "#8b90a9", "#585b6f", "#a6e3a1", "#f38ba8"),
        ["Everblush"] = new("default", "#67b0e8", "#141b1e", "#1c2326", "#2b3235", "#dadada", "#8a8d8e", "#54595b", "#8ccf7e", "#e57474"),
        ["Everforest"] = new("graphite", "#7fbbb3", "#2d353b", "#343e43", "#424e52", "#d3c6aa", "#a39d8a", "#6f6f67", "#a7c080", "#e67e80"),
        ["Rose Pine"] = new("midnight", "#ebbcba", "#191724", "#211e2d", "#2f2c3e", "#e0def4", "#8c8a9c", "#585665", "#9ccfd8", "#eb6f92"),
        ["Gruvbox"] = new("warm", "#7daea3", "#282828", "#31302f", "#433e3c", "#d4be98", "#a6967a", "#6b6253", "#a9b665", "#ea6962"),
        ["Kanagawa"] = new("midnight", "#dcd7ba", "#1f1f28", "#262631", "#343443", "#dcd7ba", "#959283", "#5e5c59", "#98bb6c", "#e82424"),
        ["Nord"] = new("midnight", "#81a1c1", "#2e3440", "#353c4a", "#414a5c", "#d8dee9", "#a2a8b3", "#696f7a", "#a3be8c", "#bf616a"),
        ["Tokyo Night"] = new("midnight", "#7aa2f7", "#1a1b26", "#202231", "#2b3045", "#c0caf5", "#868dac", "#54596f", "#73daca", "#f7768e"),
    };

    private readonly SemaphoreSlim _wake = new(0, 1);
    private readonly Lock _syncLock = new();

    private static string StateDir()
    {
        var xdg = Environment.GetEnvironmentVariable("XDG_STATE_HOME");
        var baseDir = string.IsNullOrWhiteSpace(xdg)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".local", "state")
            : xdg;
        return Path.Combine(baseDir, "frameshell");
    }

    public void SyncNow()
    {
        try { _wake.Release(); } catch (SemaphoreFullException) { }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!OperatingSystem.IsLinux()) return;

        var dir = StateDir();
        using var watcher = CreateWatcher(dir);
        ApplySync();

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await _wake.WaitAsync(TimeSpan.FromSeconds(5), stoppingToken);
                // Coalesce rapid wallpaper + theme writes from scripts.
                await Task.Delay(120, stoppingToken);
                while (_wake.CurrentCount > 0) _wake.Wait(0);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            ApplySync();
        }
    }

    private FileSystemWatcher? CreateWatcher(string dir)
    {
        if (!Directory.Exists(dir)) return null;
        try
        {
            var w = new FileSystemWatcher(dir)
            {
                NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.FileName | NotifyFilters.CreationTime,
                EnableRaisingEvents = true,
            };
            w.Changed += (_, e) => { if (IsWatchedFile(e.Name)) SyncNow(); };
            w.Created += (_, e) => { if (IsWatchedFile(e.Name)) SyncNow(); };
            w.Renamed += (_, e) => { if (IsWatchedFile(e.Name)) SyncNow(); };
            return w;
        }
        catch (Exception ex)
        {
            log.LogDebug(ex, "Could not watch {Dir}", dir);
            return null;
        }
    }

    private static bool IsWatchedFile(string? name) =>
        string.Equals(name, "wallpaper", StringComparison.OrdinalIgnoreCase) ||
        string.Equals(name, "theme", StringComparison.OrdinalIgnoreCase);

    internal void ApplySync()
    {
        lock (_syncLock)
        {
            var current = cfg.Get();
            if (!current.Display.FollowDesktop)
            {
                if (current.Display.DesktopTheme is not null) ClearDesktopTheme();
                return;
            }

            var dir = StateDir();
            if (!Directory.Exists(dir)) return;

            var touchedWallpaper = SyncWallpaper(Path.Combine(dir, "wallpaper"));
            var touchedTheme = SyncTheme(Path.Combine(dir, "theme"));
            if (touchedWallpaper && !touchedTheme)
                cfg.Touch();
        }
    }

    private void ClearDesktopTheme()
    {
        var version = cfg.Version;
        var current = cfg.Get();
        var clone = JsonSerializer.Deserialize<AgentConfig>(
            JsonSerializer.Serialize(current, ConfigStore.WriteOpts),
            ConfigStore.ReadOpts);
        if (clone is null) return;
        clone.Display.DesktopTheme = null;
        cfg.Save(JsonSerializer.Serialize(clone, ConfigStore.WriteOpts), version);
    }

    private bool SyncWallpaper(string stateFile)
    {
        if (!File.Exists(stateFile)) return false;
        string? picPath;
        try
        {
            picPath = File.ReadLines(stateFile).FirstOrDefault(l => !string.IsNullOrWhiteSpace(l))?.Trim();
        }
        catch { return false; }

        if (string.IsNullOrWhiteSpace(picPath) || !File.Exists(picPath)) return false;

        try
        {
            var info = new FileInfo(picPath);
            if (info.Length == 0) return false;
            var bytes = info.Length <= WallpaperStore.MaxBytes
                ? File.ReadAllBytes(picPath)
                : DownscaleJpeg(picPath);
            if (bytes is null || bytes.Length == 0 || bytes.Length > WallpaperStore.MaxBytes) return false;
            var rev = WallpaperStore.ContentRevision(bytes);
            if (wallpaper.Revision() == rev) return false;

            var err = wallpaper.Save(bytes);
            if (err is not null)
            {
                log.LogWarning("Desktop wallpaper sync failed: {Error}", err);
                return false;
            }
            log.LogInformation("Synced PC wallpaper from {Path}", picPath);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private byte[]? DownscaleJpeg(string picPath)
    {
        var tmp = Path.Combine(Path.GetTempPath(), $"phonebox-wp-{Guid.NewGuid():N}.jpg");
        try
        {
            var psi = new System.Diagnostics.ProcessStartInfo("ffmpeg")
            {
                RedirectStandardError = true,
                RedirectStandardOutput = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            psi.ArgumentList.Add("-y");
            psi.ArgumentList.Add("-i");
            psi.ArgumentList.Add(picPath);
            psi.ArgumentList.Add("-vf");
            psi.ArgumentList.Add("scale='min(2400,iw)':-2");
            psi.ArgumentList.Add("-q:v");
            psi.ArgumentList.Add("3");
            psi.ArgumentList.Add(tmp);
            using var proc = System.Diagnostics.Process.Start(psi);
            if (proc is null || !proc.WaitForExit(10_000) || proc.ExitCode != 0 || !File.Exists(tmp)) return null;
            return File.ReadAllBytes(tmp);
        }
        catch (Exception ex)
        {
            log.LogDebug(ex, "Could not downscale oversized wallpaper {Path}", picPath);
            return null;
        }
        finally
        {
            try { File.Delete(tmp); } catch { }
        }
    }

    private static string HexToRgba(string hex, double alpha)
    {
        var h = hex.AsSpan().TrimStart('#');
        if (h.Length != 6 ||
            !byte.TryParse(h[..2], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var r) ||
            !byte.TryParse(h.Slice(2, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var g) ||
            !byte.TryParse(h.Slice(4, 2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var b))
            return $"rgba(255, 255, 255, {alpha.ToString("0.##", CultureInfo.InvariantCulture)})";
        return $"rgba({r}, {g}, {b}, {alpha.ToString("0.##", CultureInfo.InvariantCulture)})";
    }

    private bool SyncTheme(string stateFile)
    {
        if (!File.Exists(stateFile)) return false;
        string? name;
        try
        {
            name = File.ReadLines(stateFile).FirstOrDefault(l => !string.IsNullOrWhiteSpace(l))?.Trim();
        }
        catch { return false; }

        if (string.IsNullOrWhiteSpace(name) || !ThemeMap.TryGetValue(name, out var spec)) return false;

        var palette = new DesktopPalette
        {
            Name = name,
            Bg = spec.Bg,
            Card = HexToRgba(spec.CardHex, 0.42),
            CardHi = HexToRgba(spec.CardHex, 0.62),
            Line = HexToRgba(spec.BorderHex, 0.55),
            Text = spec.Text,
            Muted = spec.Muted,
            Dim = spec.Dim,
            Ok = spec.Ok,
            Err = spec.Err,
        };

        var version = cfg.Version;
        var current = cfg.Get();
        var prev = current.Display.DesktopTheme;
        if (string.Equals(current.Display.Theme, spec.BaseTheme, StringComparison.OrdinalIgnoreCase) &&
            string.Equals(current.Display.Accent, spec.Accent, StringComparison.OrdinalIgnoreCase) &&
            prev is not null &&
            prev.Name == palette.Name &&
            prev.Bg == palette.Bg &&
            prev.Card == palette.Card &&
            prev.Line == palette.Line &&
            prev.Text == palette.Text &&
            prev.Muted == palette.Muted)
            return false;

        var clone = JsonSerializer.Deserialize<AgentConfig>(
            JsonSerializer.Serialize(current, ConfigStore.WriteOpts),
            ConfigStore.ReadOpts);
        if (clone is null) return false;

        clone.Display.Theme = spec.BaseTheme;
        clone.Display.Accent = spec.Accent;
        clone.Display.DesktopTheme = palette;
        var err = cfg.Save(JsonSerializer.Serialize(clone, ConfigStore.WriteOpts), version);
        if (err is null)
            log.LogInformation("Synced PC theme '{Name}' -> {Theme} / {Accent}", name, spec.BaseTheme, spec.Accent);
        return err is null;
    }
}
