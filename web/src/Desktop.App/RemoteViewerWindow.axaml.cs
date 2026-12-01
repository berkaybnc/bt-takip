using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Media.Imaging;
using Avalonia.Platform.Storage;
using Avalonia.Threading;
using Desktop.App.Services;
using Microsoft.AspNetCore.SignalR.Client;
using Shared.Contracts.Models;

namespace Desktop.App;

public partial class RemoteViewerWindow : Window
{
    private readonly HubConnection _hub = null!;
    private readonly FileTransferService _fileTransfer = null!;
    private readonly string _sessionId = string.Empty;
    private readonly string _partnerId = string.Empty;
    private DateTime _lastMouseMoveSent = DateTime.MinValue;
    private Bitmap? _currentBitmap;
    private bool _closedNotified;

    public RemoteViewerWindow()
    {
        InitializeComponent();
    }

    public RemoteViewerWindow(
        HubConnection hub,
        FileTransferService fileTransfer,
        string sessionId,
        string partnerId)
    {
        InitializeComponent();
        _hub = hub;
        _fileTransfer = fileTransfer;
        _sessionId = sessionId;
        _partnerId = partnerId;

        Title = $"IT Platform Desk — {partnerId}";
        SessionHeaderText.Text = $"Hedef: {partnerId} • Oturum: {sessionId[..Math.Min(8, sessionId.Length)]}";

        Closing += async (_, _) => await NotifyCloseAsync();
        KeyDown += OnWindowKeyDown;
    }

    public string SessionId => _sessionId;

    public void UpdateFrame(RemoteFrameDto frame)
    {
        Dispatcher.UIThread.Post(() =>
        {
            try
            {
                var bytes = Convert.FromBase64String(frame.ImageBase64);
                using var ms = new MemoryStream(bytes);
                var nextBitmap = new Bitmap(ms);

                var oldBitmap = _currentBitmap;
                _currentBitmap = nextBitmap;
                RemoteScreenImage.Source = nextBitmap;
                oldBitmap?.Dispose();

                WaitingOverlayText.IsVisible = false;
                var latencyMs = Math.Max(0, (int)(DateTime.UtcNow - frame.CapturedAtUtc).TotalMilliseconds);
                FrameStatsText.Text = $"{frame.Width}x{frame.Height} • Kare #{frame.SequenceNumber} • ~{latencyMs} ms";
            }
            catch (Exception ex)
            {
                ViewerStatusText.Text = $"Kare işleme hatası: {ex.Message}";
            }
        });
    }

    public void ShowStatus(string message)
    {
        Dispatcher.UIThread.Post(() => ViewerStatusText.Text = $"[{DateTime.Now:HH:mm:ss}] {message}");
    }

    public void HandleSessionEnded(string reason)
    {
        Dispatcher.UIThread.Post(() =>
        {
            _closedNotified = true;
            WaitingOverlayText.Text = $"Oturum sonlandı: {reason}";
            WaitingOverlayText.IsVisible = true;
            ViewerStatusText.Text = $"Oturum sonlandı: {reason}";
        });
    }

    private async void OnSendFileClicked(object? sender, RoutedEventArgs e)
    {
        try
        {
            var files = await StorageProvider.OpenFilePickerAsync(new FilePickerOpenOptions
            {
                Title = "Uzak Cihaza Gönderilecek Dosyayı Seçin",
                AllowMultiple = false
            });

            var file = files.FirstOrDefault();
            var localPath = file?.TryGetLocalPath();
            if (string.IsNullOrWhiteSpace(localPath)) return;

            ViewerStatusText.Text = $"Gönderiliyor: {Path.GetFileName(localPath)}...";
            await _fileTransfer.SendFileAsync(_hub, _sessionId, localPath, (sent, total) =>
            {
                Dispatcher.UIThread.Post(() =>
                    ViewerStatusText.Text = $"Gönderiliyor: {Path.GetFileName(localPath)} ({sent}/{total} parça)");
            });
            ViewerStatusText.Text = $"Dosya gönderildi, karşı taraf onayı bekleniyor: {Path.GetFileName(localPath)}";
        }
        catch (Exception ex)
        {
            ViewerStatusText.Text = $"Dosya gönderme hatası: {ex.Message}";
        }
    }

    private async void OnEndSessionClicked(object? sender, RoutedEventArgs e)
    {
        await NotifyCloseAsync();
        Close();
    }

    private async void OnScreenPointerMoved(object? sender, PointerEventArgs e)
    {
        if (InteractiveControlCheck.IsChecked != true) return;
        if ((DateTime.UtcNow - _lastMouseMoveSent).TotalMilliseconds < 50) return;
        _lastMouseMoveSent = DateTime.UtcNow;

        var (nx, ny, ok) = GetNormalizedCoords(e);
        if (!ok) return;

        await SendInputAsync(new RemoteInputEventDto
        {
            SessionId = _sessionId,
            EventType = "MouseMove",
            NormalizedX = nx,
            NormalizedY = ny
        });
    }

    private async void OnScreenPointerPressed(object? sender, PointerPressedEventArgs e)
    {
        if (InteractiveControlCheck.IsChecked != true) return;
        var (nx, ny, ok) = GetNormalizedCoords(e);
        if (!ok) return;

        var props = e.GetCurrentPoint(RemoteScreenImage).Properties;
        var button = props.IsRightButtonPressed ? "Right" : "Left";

        await SendInputAsync(new RemoteInputEventDto
        {
            SessionId = _sessionId,
            EventType = "MouseDown",
            NormalizedX = nx,
            NormalizedY = ny,
            Button = button
        });
    }

    private async void OnScreenPointerReleased(object? sender, PointerReleasedEventArgs e)
    {
        if (InteractiveControlCheck.IsChecked != true) return;
        var (nx, ny, ok) = GetNormalizedCoords(e);
        if (!ok) return;

        var button = e.InitialPressMouseButton == MouseButton.Right ? "Right" : "Left";

        await SendInputAsync(new RemoteInputEventDto
        {
            SessionId = _sessionId,
            EventType = "MouseUp",
            NormalizedX = nx,
            NormalizedY = ny,
            Button = button
        });
    }

    private async void OnScreenPointerWheelChanged(object? sender, PointerWheelEventArgs e)
    {
        if (InteractiveControlCheck.IsChecked != true) return;
        var (nx, ny, ok) = GetNormalizedCoords(e);
        if (!ok) return;

        await SendInputAsync(new RemoteInputEventDto
        {
            SessionId = _sessionId,
            EventType = "MouseWheel",
            NormalizedX = nx,
            NormalizedY = ny,
            WheelDelta = (int)Math.Round(e.Delta.Y)
        });
    }

    private async void OnWindowKeyDown(object? sender, KeyEventArgs e)
    {
        if (InteractiveControlCheck.IsChecked != true) return;
        await SendInputAsync(new RemoteInputEventDto
        {
            SessionId = _sessionId,
            EventType = "KeyDown",
            Key = e.Key.ToString()
        });
    }

    private (double X, double Y, bool Ok) GetNormalizedCoords(PointerEventArgs e)
    {
        var bounds = RemoteScreenImage.Bounds;
        if (bounds.Width <= 1 || bounds.Height <= 1) return (0, 0, false);

        var pos = e.GetPosition(RemoteScreenImage);
        var nx = Math.Clamp(pos.X / bounds.Width, 0.0, 1.0);
        var ny = Math.Clamp(pos.Y / bounds.Height, 0.0, 1.0);
        return (nx, ny, true);
    }

    private async Task SendInputAsync(RemoteInputEventDto evt)
    {
        if (_hub.State != HubConnectionState.Connected) return;
        try
        {
            await _hub.InvokeAsync("SendRemoteInput", evt);
        }
        catch
        {
            // Avoid UI interruption on transient input drop
        }
    }

    private async Task NotifyCloseAsync()
    {
        if (_closedNotified) return;
        _closedNotified = true;

        if (_hub.State == HubConnectionState.Connected)
        {
            try
            {
                await _hub.InvokeAsync("EndRemoteSession", _sessionId, "İzleyici oturumu kapattı.");
            }
            catch
            {
                // Ignore disconnect race
            }
        }
    }
}
