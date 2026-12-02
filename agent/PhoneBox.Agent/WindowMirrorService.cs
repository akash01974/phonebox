using System.Diagnostics;
using System.Text.Json;

namespace PhoneBox.Agent;

/// <summary>
/// Captures a live desktop application window (e.g. Spotify) on Linux/Hyprland using hyprctl + grim.
/// </summary>
public sealed class WindowMirrorService(ILogger<WindowMirrorService> log)
{
    private readonly Lock _gate = new();
    private readonly Dictionary<string, (long AtMs, byte[]? Jpeg, string? Error)> _cache = new(StringComparer.OrdinalIgnoreCase);

    public async Task<(byte[]? Jpeg, string? Error)> CaptureAsync(string? appQuery, CancellationToken ct)
    {
        if (!OperatingSystem.IsLinux())
            return (null, "Window mirror requires Linux/Hyprland");

        var query = string.IsNullOrWhiteSpace(appQuery) ? "spotify" : appQuery.Trim();
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        lock (_gate)
        {
            if (_cache.TryGetValue(query, out var hit) && now - hit.AtMs < 220)
                return (hit.Jpeg, hit.Error);
        }

        var result = await CaptureUncachedAsync(query, ct);
        lock (_gate)
        {
            _cache[query] = (DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), result.Jpeg, result.Error);
        }
        return result;
    }

    private async Task<(byte[]? Jpeg, string? Error)> CaptureUncachedAsync(string query, CancellationToken ct)
    {
        var rect = await FindHyprlandWindowAsync(query, ct);
        if (rect is null)
            return (null, $"No open window matching '{query}'");

        var (x, y, w, h) = rect.Value;
        var geom = $"{x},{y} {w}x{h}";
        try
        {
            var psi = new ProcessStartInfo("grim")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            EnsureWaylandEnv(psi);
            psi.ArgumentList.Add("-g");
            psi.ArgumentList.Add(geom);
            psi.ArgumentList.Add("-t");
            psi.ArgumentList.Add("jpeg");
            psi.ArgumentList.Add("-q");
            psi.ArgumentList.Add("80");
            psi.ArgumentList.Add("-");

            using var proc = Process.Start(psi);
            if (proc is null) return (null, "grim failed to start");

            using var ms = new MemoryStream();
            await proc.StandardOutput.BaseStream.CopyToAsync(ms, ct);
            await proc.WaitForExitAsync(ct);
            if (proc.ExitCode != 0 || ms.Length == 0)
            {
                var err = await proc.StandardError.ReadToEndAsync(ct);
                log.LogDebug("grim exited {Code}: {Err}", proc.ExitCode, err);
                return (null, "Capture failed");
            }
            return (ms.ToArray(), null);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.LogDebug(ex, "Window mirror capture failed for {Query}", query);
            return (null, "grim not available");
        }
    }

    private static async Task<(int X, int Y, int W, int H)?> FindHyprlandWindowAsync(string query, CancellationToken ct)
    {
        try
        {
            var psi = new ProcessStartInfo("hyprctl")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            EnsureWaylandEnv(psi);
            psi.ArgumentList.Add("clients");
            psi.ArgumentList.Add("-j");

            using var proc = Process.Start(psi);
            if (proc is null) return null;
            var json = await proc.StandardOutput.ReadToEndAsync(ct);
            await proc.WaitForExitAsync(ct);
            if (proc.ExitCode != 0 || string.IsNullOrWhiteSpace(json)) return null;

            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return null;

            (int X, int Y, int W, int H)? titleMatch = null;
            foreach (var client in doc.RootElement.EnumerateArray())
            {
                if (client.TryGetProperty("mapped", out var mapped) && mapped.ValueKind == JsonValueKind.False)
                    continue;
                var cls = client.TryGetProperty("class", out var c) ? c.GetString() ?? "" : "";
                var initCls = client.TryGetProperty("initialClass", out var ic) ? ic.GetString() ?? "" : "";
                var title = client.TryGetProperty("title", out var t) ? t.GetString() ?? "" : "";

                var classHit = cls.Contains(query, StringComparison.OrdinalIgnoreCase) ||
                               initCls.Contains(query, StringComparison.OrdinalIgnoreCase);
                var titleHit = title.Contains(query, StringComparison.OrdinalIgnoreCase);
                if (!classHit && !titleHit) continue;

                if (!client.TryGetProperty("at", out var at) || at.GetArrayLength() < 2) continue;
                if (!client.TryGetProperty("size", out var size) || size.GetArrayLength() < 2) continue;
                var x = at[0].GetInt32();
                var y = at[1].GetInt32();
                var w = size[0].GetInt32();
                var h = size[1].GetInt32();
                if (w <= 20 || h <= 20) continue;

                if (classHit) return (x, y, w, h);
                titleMatch ??= (x, y, w, h);
            }
            return titleMatch;
        }
        catch
        {
            return null;
        }
    }

    private static void EnsureWaylandEnv(ProcessStartInfo psi)
    {
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR")))
            psi.Environment["XDG_RUNTIME_DIR"] = $"/run/user/{geteuid()}";
        if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WAYLAND_DISPLAY")))
            psi.Environment["WAYLAND_DISPLAY"] = "wayland-1";
    }

    [System.Runtime.InteropServices.DllImport("libc")]
    private static extern uint geteuid();
}
