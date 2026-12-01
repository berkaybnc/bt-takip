using System.Diagnostics;
using System.Runtime.InteropServices;
using Shared.Contracts.Models;

namespace Desktop.App.Services;

public sealed class RemoteInputService(ScreenCaptureService screen)
{
    public void ApplyInput(RemoteInputEventDto evt)
    {
        var (w, h) = screen.GetPrimaryScreenSize();
        var x = Math.Clamp(evt.NormalizedX, 0.0, 1.0) * w;
        var y = Math.Clamp(evt.NormalizedY, 0.0, 1.0) * h;

        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                ApplyMacInput(evt, x, y);
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                ApplyWindowsInput(evt, (int)x, (int)y);
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                ApplyLinuxInput(evt, (int)x, (int)y);
            }
        }
        catch
        {
            // Ignore OS permission errors (e.g., macOS Accessibility permission not yet granted)
        }
    }

    private static void ApplyMacInput(RemoteInputEventDto evt, double x, double y)
    {
        var point = new CGPoint { X = x, Y = y };
        var isRight = string.Equals(evt.Button, "Right", StringComparison.OrdinalIgnoreCase);

        uint? cgType = evt.EventType switch
        {
            "MouseMove" => 5, // kCGEventMouseMoved
            "MouseDown" => isRight ? 3u : 1u, // RightMouseDown : LeftMouseDown
            "MouseUp" => isRight ? 4u : 2u,   // RightMouseUp : LeftMouseUp
            _ => null
        };

        if (cgType is not null)
        {
            var button = isRight ? 1u : 0u;
            var cgEvt = CGEventCreateMouseEvent(IntPtr.Zero, cgType.Value, point, button);
            if (cgEvt != IntPtr.Zero)
            {
                CGEventPost(0, cgEvt);
                CFRelease(cgEvt);
            }
        }
    }

    private static void ApplyWindowsInput(RemoteInputEventDto evt, int x, int y)
    {
        var isRight = string.Equals(evt.Button, "Right", StringComparison.OrdinalIgnoreCase);

        switch (evt.EventType)
        {
            case "MouseMove":
                SetCursorPos(x, y);
                break;
            case "MouseDown":
                SetCursorPos(x, y);
                mouse_event(isRight ? 0x0008u : 0x0002u, 0, 0, 0, UIntPtr.Zero);
                break;
            case "MouseUp":
                SetCursorPos(x, y);
                mouse_event(isRight ? 0x0010u : 0x0004u, 0, 0, 0, UIntPtr.Zero);
                break;
            case "MouseWheel":
                mouse_event(0x0800u, 0, 0, evt.WheelDelta * 120, UIntPtr.Zero);
                break;
        }
    }

    private static void ApplyLinuxInput(RemoteInputEventDto evt, int x, int y)
    {
        var button = string.Equals(evt.Button, "Right", StringComparison.OrdinalIgnoreCase) ? "3" : "1";
        var args = evt.EventType switch
        {
            "MouseMove" => $"mousemove {x} {y}",
            "MouseDown" => $"mousemove {x} {y} mousedown {button}",
            "MouseUp" => $"mousemove {x} {y} mouseup {button}",
            "KeyDown" when !string.IsNullOrWhiteSpace(evt.Key) => $"key {evt.Key}",
            _ => null
        };

        if (args is null) return;
        Process.Start(new ProcessStartInfo
        {
            FileName = "xdotool",
            Arguments = args,
            UseShellExecute = false,
            CreateNoWindow = true
        });
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct CGPoint
    {
        public double X;
        public double Y;
    }

    [DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")]
    private static extern IntPtr CGEventCreateMouseEvent(IntPtr source, uint mouseType, CGPoint mouseCursorPosition, uint mouseButton);

    [DllImport("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")]
    private static extern void CGEventPost(uint tap, IntPtr cgEvent);

    [DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")]
    private static extern void CFRelease(IntPtr cf);

    [DllImport("user32.dll")]
    private static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll")]
    private static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, UIntPtr dwExtraInfo);
}
