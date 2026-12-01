using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Desktop.App.Services;

public sealed class ScreenCaptureService
{
    private readonly string _tempFile = Path.Combine(Path.GetTempPath(), $"itplatform-frame-{Environment.ProcessId}.jpg");

    public (int Width, int Height) GetPrimaryScreenSize()
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var main = CGMainDisplayID();
                var w = (int)CGDisplayPixelsWide(main);
                var h = (int)CGDisplayPixelsHigh(main);
                if (w > 0 && h > 0) return (w, h);
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var w = GetSystemMetrics(0);
                var h = GetSystemMetrics(1);
                if (w > 0 && h > 0) return (w, h);
            }
        }
        catch
        {
            // Fallback to standard HD dimensions
        }

        return (1920, 1080);
    }

    public async Task<(byte[] Bytes, int Width, int Height)?> CaptureJpegAsync(CancellationToken ct = default)
    {
        var (w, h) = GetPrimaryScreenSize();

        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var ok = await RunProcessAsync("screencapture", $"-x -C -t jpg \"{_tempFile}\"", ct);
                if (ok && File.Exists(_tempFile))
                {
                    var bytes = await File.ReadAllBytesAsync(_tempFile, ct);
                    return (bytes, w, h);
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                var ok = await RunProcessAsync("scrot", $"-o -q 65 \"{_tempFile}\"", ct);
                if (!ok)
                {
                    ok = await RunProcessAsync("grim", $"-t jpeg -q 65 \"{_tempFile}\"", ct);
                }

                if (ok && File.Exists(_tempFile))
                {
                    var bytes = await File.ReadAllBytesAsync(_tempFile, ct);
                    return (bytes, w, h);
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var psScript =
                    "Add-Type -AssemblyName System.Windows.Forms,System.Drawing;" +
                    "$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;" +
                    "$bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height);" +
                    "$g=[System.Drawing.Graphics]::FromImage($bmp);" +
                    "$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);" +
                    $"$bmp.Save('{_tempFile.Replace("'", "''")}',[System.Drawing.Imaging.ImageFormat]::Jpeg);" +
                    "$g.Dispose();$bmp.Dispose();";

                var ok = await RunProcessAsync("powershell", $"-NoProfile -NonInteractive -Command \"{psScript}\"", ct);
                if (ok && File.Exists(_tempFile))
                {
                    var bytes = await File.ReadAllBytesAsync(_tempFile, ct);
                    return (bytes, w, h);
                }
            }
        }
        catch
        {
            // Ignore transient capture errors
        }

        return null;
    }

    private static async Task<bool> RunProcessAsync(string fileName, string arguments, CancellationToken ct)
    {
        try
        {
            using var proc = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = fileName,
                    Arguments = arguments,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardError = true,
                    RedirectStandardOutput = true
                }
            };
            proc.Start();
            await proc.WaitForExitAsync(ct);
            return proc.ExitCode == 0;
        }
        catch
        {
            return false;
        }
    }

    [DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")]
    private static extern uint CGMainDisplayID();

    [DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")]
    private static extern nuint CGDisplayPixelsWide(uint display);

    [DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")]
    private static extern nuint CGDisplayPixelsHigh(uint display);

    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int nIndex);
}
