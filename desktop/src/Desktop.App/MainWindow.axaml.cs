using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using Agent.Service.Services;
using Avalonia.Controls;
using Avalonia.Interactivity;
using Avalonia.Media;
using Avalonia.Threading;
using Desktop.App.Services;
using Microsoft.AspNetCore.SignalR.Client;
using Shared.Contracts.Models;

namespace Desktop.App;

public partial class MainWindow : Window
{
    private readonly SystemInventoryCollector _collector = new();
    private readonly AdvancedMonitoringCollector _monitoringCollector;
    private readonly RansomwareWatchService _ransomwareWatcher = new();
    private readonly ScreenCaptureService _screenCapture = new();
    private readonly RemoteInputService _remoteInput;
    private readonly FileTransferService _fileTransfer = new();
    private readonly HttpClient _http = new();
    private readonly DispatcherTimer _telemetryTimer;

    private HubConnection? _hub;
    private RemoteViewerWindow? _activeViewer;
    private RemoteSessionRequestDto? _pendingIncomingRequest;
    private CancellationTokenSource? _hostStreamCts;
    private string? _activeHostSessionId;

    public MainWindow()
    {
        InitializeComponent();
        _monitoringCollector = new AdvancedMonitoringCollector(_collector);
        _remoteInput = new RemoteInputService(_screenCapture);

        YourRemoteIdText.Text = _collector.RemoteId;
        KpiRemoteIdText.Text = _collector.RemoteId;
        SidebarRemoteIdText.Text = $"ID: {_collector.RemoteId}";
        ConnectionPasswordText.Text = GeneratePassword();
        LoadExternalConfigIfPresent();
        InventorySummaryText.Text = "Envanter arka planda taranıyor...";
        MonitoringSummaryText.Text = "Sistem izleme arka planda taranıyor...";

        _telemetryTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(10) };
        _telemetryTimer.Tick += async (_, _) => await SendTelemetryTickAsync();

        Opened += async (_, _) =>
        {
            try
            {
                var snap = await Task.Run(() => _collector.CollectTelemetry());
                UpdateLocalKpis(snap);
            }
            catch { }

            if (!string.IsNullOrWhiteSpace(CustomerTokenBox.Text))
            {
                OnConnectClicked(null, new RoutedEventArgs());
            }
            else
            {
                try
                {
                    var token = (CustomerTokenBox.Text ?? "demo-org-token").Trim();
                    var inv = await Task.Run(() => _collector.CollectInventory(token));
                    ApplyLocalInventory(inv);
                }
                catch { }
                try
                {
                    var mon = await Task.Run(() => _monitoringCollector.CollectSnapshot());
                    ApplyLocalMonitoring(mon);
                }
                catch { }
            }
        };
    }

    private void LoadExternalConfigIfPresent()
    {
        try
        {
            var cfgPath = Path.Combine(AppContext.BaseDirectory, "agent-config.json");
            if (!File.Exists(cfgPath)) return;
            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(cfgPath));
            if (doc.RootElement.TryGetProperty("ServerUrl", out var url) && !string.IsNullOrWhiteSpace(url.GetString()))
                ServerUrlBox.Text = url.GetString();
            if (doc.RootElement.TryGetProperty("CustomerToken", out var tok) && !string.IsNullOrWhiteSpace(tok.GetString()))
                CustomerTokenBox.Text = tok.GetString();
        }
        catch
        {
            // Ignore malformed external config
        }
    }

    private void OnNavClicked(object? sender, RoutedEventArgs e)
    {
        if (sender is not Button btn || btn.Tag is not string view) return;

        DashboardView.IsVisible = view is "dashboard" or "connection";
        DeskView.IsVisible = view == "desk";
        InventoryView.IsVisible = view == "inventory";
        MonitoringView.IsVisible = view == "monitoring";
        TicketsView.IsVisible = view == "tickets";

        PageHeaderTitle.Text = view switch
        {
            "desk" => "Uzak Masaüstü (Desk)",
            "inventory" => "Cihaz Envanteri",
            "monitoring" => "Sistem İzleme & Güvenlik",
            "tickets" => "Destek Talepleri",
            "connection" => "Sunucu Bağlantısı",
            _ => "Kontrol Paneli"
        };

        var buttons = new[] { NavDashboardBtn, NavDeskBtn, NavMonitoringBtn, NavTicketsBtn, NavInventoryBtn, NavConnectionBtn };
        foreach (var b in buttons)
        {
            var active = string.Equals(b.Tag?.ToString(), view, StringComparison.Ordinal);
            b.Background = new SolidColorBrush(Color.Parse(active ? "#27272C" : "Transparent"));
            b.Foreground = new SolidColorBrush(Color.Parse(active ? "#FFFFFF" : "#A1A1AA"));
        }
    }

    private void UpdateLocalKpis(TelemetrySnapshotDto snapshot)
    {
        KpiCpuText.Text = $"{snapshot.CpuUsagePercent:F1}%";
        KpiRamText.Text = $"{snapshot.RamUsagePercent:F1}%";
        KpiDiskText.Text = $"{snapshot.DiskUsagePercent:F1}%";
    }

    private async void OnConnectClicked(object? sender, RoutedEventArgs e)
    {
        var serverUrl = (ServerUrlBox.Text ?? "https://envanter.medicom.net.tr").Trim().TrimEnd('/');
        if (string.IsNullOrWhiteSpace(serverUrl) || serverUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase))
            serverUrl = "https://envanter.medicom.net.tr";
        var token = (CustomerTokenBox.Text ?? "demo-org-token").Trim();

        try
        {
            SetFooter($"Sunucuya bağlanılıyor: {serverUrl}...");
            _hub = new HubConnectionBuilder()
                .WithUrl($"{serverUrl}/hubs/agent")
                .WithAutomaticReconnect()
                .Build();
            _hub.ServerTimeout = TimeSpan.FromMinutes(2);
            _hub.KeepAliveInterval = TimeSpan.FromSeconds(15);
            _hub.Reconnected += async _ =>
            {
                try
                {
                    var reinv = await Task.Run(() => _collector.CollectInventory(token));
                    await _hub.InvokeAsync("RegisterAgent", reinv);
                }
                catch { }
            };

            RegisterHubHandlers(token, serverUrl);

            await _hub.StartAsync();

            _ransomwareWatcher.Start(_collector.DeviceId, Environment.MachineName, async alert =>
            {
                if (_hub?.State == HubConnectionState.Connected)
                    await _hub.InvokeAsync("ReportRansomwareAlert", alert);
            });

            var inventory = await Task.Run(() => _collector.CollectInventory(token));
            ApplyLocalInventory(inventory);
            await _hub.InvokeAsync("RegisterAgent", inventory);
            await SendTelemetryTickAsync();
            var monSnapshot = await Task.Run(() => _monitoringCollector.CollectSnapshot());
            ApplyLocalMonitoring(monSnapshot);
            await _hub.InvokeAsync("SendAdvancedMonitoring", monSnapshot);

            _telemetryTimer.Start();
            SetConnectedVisuals(true, serverUrl);
            SetFooter($"Bağlandı ve envanter gönderildi ({inventory.Hostname}).");
        }
        catch (Exception ex)
        {
            SetConnectedVisuals(false, serverUrl);
            SetFooter($"Bağlantı hatası: {ex.Message}");
        }
    }

    private void RegisterHubHandlers(string token, string serverUrl)
    {
        if (_hub is null) return;

        _hub.On("RequestInventoryRefresh", async () =>
        {
            var inv = await Task.Run(() => _collector.CollectInventory(token));
            if (_hub.State == HubConnectionState.Connected)
                await _hub.InvokeAsync("SendInventory", inv);
            Dispatcher.UIThread.Post(() => ApplyLocalInventory(inv));
        });

        _hub.On<SoftwareDeploymentCommandDto>("DeploySoftwarePackage", async cmd =>
        {
            Dispatcher.UIThread.Post(() => SetFooter($"Yazılım dağıtımı başlatıldı: {cmd.PackageName}"));
            var (ok, exitCode, output) = await AgentCommandRunner.ExecuteSoftwareDeploymentAsync(cmd, CancellationToken.None);
            if (_hub.State == HubConnectionState.Connected)
                await _hub.InvokeAsync("ReportDeploymentResult", cmd.DeploymentId, _collector.DeviceId, ok, exitCode, output);
            Dispatcher.UIThread.Post(() => SetFooter($"Yazılım dağıtımı {(ok ? "tamamlandı" : "başarısız")}: {cmd.PackageName}"));
        });

        _hub.On<string, string>("RunWindowsUpdateOperation", async (opId, opType) =>
        {
            Dispatcher.UIThread.Post(() => SetFooter($"Windows Update işlemi: {opType}"));
            var (ok, details) = await AgentCommandRunner.ExecuteWindowsUpdateOperationAsync(opType, CancellationToken.None);
            if (_hub.State == HubConnectionState.Connected)
            {
                var adv = await Task.Run(() => _monitoringCollector.CollectSnapshot());
                await _hub.InvokeAsync("SendAdvancedMonitoring", adv);
                await _hub.InvokeAsync("ReportUpdateOperationResult", opId, _collector.DeviceId, ok, details);
            }
            Dispatcher.UIThread.Post(() => SetFooter($"Windows Update tamamlandı: {details}"));
        });

        _hub.On("RunSpeedTest", async () =>
        {
            Dispatcher.UIThread.Post(() => SetFooter("İnternet hız testi ölçülüyor..."));
            var (down, up, ping) = await AgentCommandRunner.ExecuteSpeedTestAsync(serverUrl, CancellationToken.None);
            if (_hub.State == HubConnectionState.Connected)
                await _hub.InvokeAsync("ReportSpeedTestResult", _collector.DeviceId, down, up, ping);
            Dispatcher.UIThread.Post(() => SetFooter($"Hız testi: ↓ {down} Mbps / ↑ {up} Mbps ({ping} ms)"));
        });

        _hub.On<List<SnmpPollTargetDto>>("PollSnmpTargets", async targets =>
        {
            if (targets is null || targets.Count == 0) return;
            var results = await SnmpPollerService.PollAllAsync(targets, _collector.DeviceId, CancellationToken.None);
            if (_hub.State == HubConnectionState.Connected)
                await _hub.InvokeAsync("ReportSnmpPollResults", results);
        });

        _hub.On<RemoteSessionRequestDto>("StartRemoteSession", req =>
        {
            Dispatcher.UIThread.Post(async () => await HandleIncomingRemoteRequestAsync(req));
        });

        _hub.On<RemoteSessionResponseDto>("RemoteSessionResponded", resp =>
        {
            Dispatcher.UIThread.Post(() =>
            {
                if (resp.Accepted)
                {
                    RemoteStatusText.Text = $"Bağlantı kabul edildi ({resp.HostRemoteId}, {resp.ScreenWidth}x{resp.ScreenHeight}).";
                    _activeViewer?.ShowStatus(RemoteStatusText.Text);
                }
                else
                {
                    RemoteStatusText.Text = $"Bağlantı reddedildi: {resp.Reason}";
                    _activeViewer?.HandleSessionEnded(resp.Reason);
                }
                SetFooter(RemoteStatusText.Text);
            });
        });

        _hub.On<RemoteFrameDto>("ReceiveRemoteFrame", frame =>
        {
            if (_activeViewer is not null && _activeViewer.SessionId == frame.SessionId)
            {
                _activeViewer.UpdateFrame(frame);
            }
        });

        _hub.On<RemoteInputEventDto>("ReceiveRemoteInput", inputEvt =>
        {
            if (_activeHostSessionId == inputEvt.SessionId)
            {
                _remoteInput.ApplyInput(inputEvt);
            }
        });

        _hub.On<FileTransferChunkDto>("ReceiveFileChunk", async chunk =>
        {
            var ack = await _fileTransfer.HandleIncomingChunkAsync(chunk);
            if (ack is not null && _hub.State == HubConnectionState.Connected)
            {
                await _hub.InvokeAsync("SendFileTransferAck", ack);
                Dispatcher.UIThread.Post(() =>
                    SetFooter($"Dosya alındı: {ack.FileName} -> {ack.SavedPath}"));
            }
        });

        _hub.On<FileTransferAckDto>("ReceiveFileTransferAck", ack =>
        {
            Dispatcher.UIThread.Post(() =>
            {
                var msg = ack.Completed
                    ? $"Dosya karşı cihaza kaydedildi: {ack.FileName} ({ack.SavedPath})"
                    : $"Dosya transferi hatası: {ack.Error}";
                _activeViewer?.ShowStatus(msg);
                SetFooter(msg);
            });
        });

        _hub.On<string, string>("RemoteSessionEnded", (sessionId, reason) =>
        {
            Dispatcher.UIThread.Post(() =>
            {
                if (_activeHostSessionId == sessionId)
                {
                    StopHostStreaming();
                    SetFooter($"Uzak masaüstü yayını sonlandı: {reason}");
                }

                if (_activeViewer is not null && _activeViewer.SessionId == sessionId)
                {
                    _activeViewer.HandleSessionEnded(reason);
                }
            });
        });
    }

    private async Task HandleIncomingRemoteRequestAsync(RemoteSessionRequestDto req)
    {
        var currentPassword = (ConnectionPasswordText.Text ?? string.Empty).Trim();
        var passwordMatches = !string.IsNullOrWhiteSpace(req.UnattendedPassword) &&
                              string.Equals(req.UnattendedPassword.Trim(), currentPassword, StringComparison.OrdinalIgnoreCase);

        if (passwordMatches)
        {
            SetFooter($"Katılımsız erişim doğrulandı ({req.RequesterName}). Ekran yayını başlıyor...");
            await AcceptIncomingSessionAsync(req);
            return;
        }

        _pendingIncomingRequest = req;
        IncomingSessionInfoText.Text = $"{req.RequesterName} ({req.Mode}) bu cihaza bağlanmak istiyor. Oturum: {req.SessionId[..Math.Min(8, req.SessionId.Length)]}";
        IncomingSessionBanner.IsVisible = true;
        SetFooter($"Onay bekleyen uzak bağlantı isteği: {req.RequesterName}");
    }

    private async void OnApproveIncomingSessionClicked(object? sender, RoutedEventArgs e)
    {
        var req = _pendingIncomingRequest;
        _pendingIncomingRequest = null;
        IncomingSessionBanner.IsVisible = false;
        if (req is not null)
        {
            await AcceptIncomingSessionAsync(req);
        }
    }

    private async void OnRejectIncomingSessionClicked(object? sender, RoutedEventArgs e)
    {
        var req = _pendingIncomingRequest;
        _pendingIncomingRequest = null;
        IncomingSessionBanner.IsVisible = false;

        if (req is not null && _hub is { State: HubConnectionState.Connected })
        {
            await _hub.InvokeAsync("RespondRemoteSession", new RemoteSessionResponseDto
            {
                SessionId = req.SessionId,
                HostRemoteId = _collector.RemoteId,
                Accepted = false,
                Reason = "Kullanıcı bağlantıyı reddetti."
            });
            SetFooter("Gelen uzak masaüstü isteği reddedildi.");
        }
    }

    private async Task AcceptIncomingSessionAsync(RemoteSessionRequestDto req)
    {
        if (_hub is not { State: HubConnectionState.Connected }) return;

        StopHostStreaming();
        _activeHostSessionId = req.SessionId;
        _hostStreamCts = new CancellationTokenSource();

        var (w, h) = _screenCapture.GetPrimaryScreenSize();
        await _hub.InvokeAsync("RespondRemoteSession", new RemoteSessionResponseDto
        {
            SessionId = req.SessionId,
            HostRemoteId = _collector.RemoteId,
            Accepted = true,
            Reason = "Bağlantı onaylandı.",
            ScreenWidth = w,
            ScreenHeight = h
        });

        _ = Task.Run(() => HostScreenStreamLoopAsync(req.SessionId, _hostStreamCts.Token));
        SetFooter($"Canlı ekran yayını başladı (Oturum: {req.SessionId[..Math.Min(8, req.SessionId.Length)]}).");
    }

    private async Task HostScreenStreamLoopAsync(string sessionId, CancellationToken ct)
    {
        long seq = 0;
        while (!ct.IsCancellationRequested && _hub is { State: HubConnectionState.Connected })
        {
            try
            {
                var captured = await _screenCapture.CaptureJpegAsync(ct);
                if (captured is not null)
                {
                    var (bytes, w, h) = captured.Value;
                    var frame = new RemoteFrameDto
                    {
                        SessionId = sessionId,
                        ImageBase64 = Convert.ToBase64String(bytes),
                        Format = "jpeg",
                        Width = w,
                        Height = h,
                        SequenceNumber = ++seq,
                        CapturedAtUtc = DateTime.UtcNow
                    };
                    await _hub.InvokeAsync("SendRemoteFrame", frame, ct);
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch
            {
                // Continue streaming on transient errors
            }

            await Task.Delay(350, ct);
        }
    }

    private void StopHostStreaming()
    {
        _hostStreamCts?.Cancel();
        _hostStreamCts?.Dispose();
        _hostStreamCts = null;
        _activeHostSessionId = null;
    }

    private async void OnDisconnectClicked(object? sender, RoutedEventArgs e)
    {
        StopHostStreaming();
        _telemetryTimer.Stop();
        if (_hub is not null)
        {
            await _hub.DisposeAsync();
            _hub = null;
        }
        SetConnectedVisuals(false, ServerUrlBox.Text ?? string.Empty);
        SetFooter("Sunucu bağlantısı kapatıldı.");
    }

    private async void OnTestConnectionClicked(object? sender, RoutedEventArgs e)
    {
        var serverUrl = (ServerUrlBox.Text ?? "http://localhost:5100").Trim().TrimEnd('/');
        try
        {
            var resp = await _http.GetAsync($"{serverUrl}/api/health");
            SetFooter(resp.IsSuccessStatusCode
                ? $"Test başarılı: {serverUrl}/api/health yanıt verdi (HTTP {(int)resp.StatusCode})."
                : $"Sunucu hata döndürdü: HTTP {(int)resp.StatusCode}");
        }
        catch (Exception ex)
        {
            SetFooter($"Test başarısız: {ex.Message}");
        }
    }

    private void OnRegeneratePasswordClicked(object? sender, RoutedEventArgs e)
    {
        ConnectionPasswordText.Text = GeneratePassword();
        SetFooter("Yeni uzak erişim parolası oluşturuldu.");
    }

    private async void OnStartRemoteConnectClicked(object? sender, RoutedEventArgs e)
    {
        if (_hub is not { State: HubConnectionState.Connected })
        {
            RemoteStatusText.Text = "Önce 'Bağlantı' sekmesinden sunucuya bağlanın.";
            return;
        }

        var targetId = (PartnerIdBox.Text ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(targetId))
        {
            RemoteStatusText.Text = "Lütfen geçerli bir Hedef Cihaz ID girin.";
            return;
        }

        var mode = (RemoteModeCombo.SelectedItem as ComboBoxItem)?.Content?.ToString() ?? "RemoteControl";
        var request = new RemoteSessionRequestDto
        {
            TargetRemoteId = targetId,
            RequesterName = Environment.UserName,
            Mode = mode,
            UnattendedPassword = PartnerPasswordBox.Text
        };

        try
        {
            _activeViewer?.Close();
            _activeViewer = new RemoteViewerWindow(_hub, _fileTransfer, request.SessionId, targetId);
            _activeViewer.Show();

            await _hub.InvokeAsync("RequestRemoteSession", request);
            RemoteStatusText.Text = $"Bağlantı isteği gönderildi: {targetId} ({mode}). Onay bekleniyor...";
            SetFooter(RemoteStatusText.Text);
        }
        catch (Exception ex)
        {
            RemoteStatusText.Text = $"Hata: {ex.Message}";
        }
    }

    private async void OnRefreshInventoryClicked(object? sender, RoutedEventArgs e)
    {
        var inventory = RenderLocalInventory();
        if (_hub is { State: HubConnectionState.Connected })
        {
            await _hub.InvokeAsync("SendInventory", inventory);
            LastUpdateText.Text = $"Son Güncelleme: {DateTime.Now:dd.MM.yyyy HH:mm:ss}";
            SetFooter("Güncel envanter sunucuya iletildi.");
        }
        else
        {
            SetFooter("Yerel envanter yenilendi (sunucuya göndermek için önce bağlanın).");
        }
    }

    private async void OnRefreshMonitoringClicked(object? sender, RoutedEventArgs e)
    {
        var snapshot = RenderLocalMonitoring();
        if (_hub is { State: HubConnectionState.Connected })
        {
            await _hub.InvokeAsync("SendAdvancedMonitoring", snapshot);
            SetFooter("Gelişmiş sistem izleme ve güvenlik raporu sunucuya gönderildi.");
        }
        else
        {
            SetFooter("Yerel sistem izleme taraması yenilendi.");
        }
    }

    private AdvancedMonitoringSnapshotDto RenderLocalMonitoring()
    {
        var snap = _monitoringCollector.CollectSnapshot();
        ApplyLocalMonitoring(snap);
        return snap;
    }

    private void ApplyLocalMonitoring(AdvancedMonitoringSnapshotDto snap)
    {
        var sb = new StringBuilder();
        sb.AppendLine("=== THERMAL & SENSORS ===");
        sb.AppendLine($"  CPU Sıcaklığı : {(snap.Thermal.CpuTempCelsius.HasValue ? $"{snap.Thermal.CpuTempCelsius:F1} °C" : "Sensör erişimi kısıtlı / yok")}");
        sb.AppendLine();
        sb.AppendLine("=== S.M.A.R.T. DİSK SAĞLIĞI ===");
        foreach (var d in snap.SmartDisks)
            sb.AppendLine($"  • {d.DriveName} [{d.Status}] — {d.Model} • Ömür: %{d.HealthPercent} • Hatalı Sektör: {d.BadSectors}");

        sb.AppendLine();
        sb.AppendLine("=== GÜNCELLEME DURUMU ===");
        sb.AppendLine($"  Servis: {snap.UpdateStatus.ServiceStatus} • Son Kontrol: {snap.UpdateStatus.LastUpdateDate} • Bekleyen: {snap.UpdateStatus.PendingCount}");

        sb.AppendLine();
        sb.AppendLine($"=== 12 GÜVENLİK KURALI TARAMASI ({snap.SecurityEvents.Count} bulgu) ===");
        if (snap.SecurityEvents.Count == 0)
        {
            sb.AppendLine("  ✓ Tüm 12 güvenlik kuralı temiz (şüpheli bulgu yok).");
        }
        else
        {
            foreach (var ev in snap.SecurityEvents)
                sb.AppendLine($"  ! [{ev.Severity}] {ev.RuleName}: {ev.Details}");
        }

        sb.AppendLine();
        sb.AppendLine($"=== ÇALIŞAN SÜREÇLER (En Yüksek RAM — Top {Math.Min(15, snap.TopProcesses.Count)}) ===");
        foreach (var p in snap.TopProcesses.Take(15))
            sb.AppendLine($"  • {p.Name,-28} PID: {p.Pid,-7} RAM: {p.MemoryMb,8:F1} MB  [{p.Status}]");

        MonitoringSummaryText.Text = sb.ToString();
        MonitoringMetaText.Text = $"{snap.SmartDisks.Count} disk • {snap.TopProcesses.Count} süreç • {snap.SecurityEvents.Count} güvenlik bulgusu";
    }

    private async void OnSubmitTicketClicked(object? sender, RoutedEventArgs e)
    {
        var serverUrl = (ServerUrlBox.Text ?? "http://localhost:5100").Trim().TrimEnd('/');
        var title = (TicketTitleBox.Text ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(title))
        {
            TicketStatusText.Text = "Lütfen bir talep başlığı girin.";
            return;
        }

        var ticket = new TicketDto
        {
            DeviceId = _collector.DeviceId,
            Hostname = Environment.MachineName,
            Title = title,
            Description = TicketDescriptionBox.Text ?? string.Empty,
            Priority = (TicketPriorityCombo.SelectedItem as ComboBoxItem)?.Content?.ToString() ?? "Orta"
        };

        try
        {
            var resp = await _http.PostAsJsonAsync($"{serverUrl}/api/tickets", ticket);
            if (resp.IsSuccessStatusCode)
            {
                TicketStatusText.Text = $"Destek talebi #{ticket.Id} oluşturuldu.";
                TicketTitleBox.Text = string.Empty;
                TicketDescriptionBox.Text = string.Empty;
            }
            else
            {
                TicketStatusText.Text = $"Talep gönderilemedi (HTTP {(int)resp.StatusCode}).";
            }
        }
        catch (Exception ex)
        {
            TicketStatusText.Text = $"Hata: {ex.Message}";
        }
    }

    private async Task SendTelemetryTickAsync()
    {
        if (_hub is not { State: HubConnectionState.Connected }) return;
        try
        {
            var snapshot = _collector.CollectTelemetry();
            UpdateLocalKpis(snapshot);
            await _hub.InvokeAsync("SendTelemetry", snapshot);
            LastUpdateText.Text = $"Son Güncelleme: {DateTime.Now:dd.MM.yyyy HH:mm:ss} • CPU %{snapshot.CpuUsagePercent:F1} • RAM %{snapshot.RamUsagePercent:F1}";
        }
        catch (Exception ex)
        {
            SetFooter($"Telemetri hatası: {ex.Message}");
        }
    }

    private HardwareInventoryDto RenderLocalInventory()
    {
        var token = (CustomerTokenBox.Text ?? "demo-org-token").Trim();
        var inv = _collector.CollectInventory(token);
        ApplyLocalInventory(inv);
        return inv;
    }

    private void ApplyLocalInventory(HardwareInventoryDto inv)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Cihaz ID       : {inv.DeviceId}");
        sb.AppendLine($"Remote ID      : {inv.RemoteId}");
        sb.AppendLine($"Host Adı       : {inv.Hostname}");
        sb.AppendLine($"İşletim Sistemi: {inv.OsName} ({inv.OsVersion}) [{inv.Architecture}]");
        sb.AppendLine($"OS Ürün Anahtarı: {inv.OsProductKey}");
        sb.AppendLine($"İşlemci        : {inv.CpuModel} ({inv.CpuCores} Çekirdek)");
        sb.AppendLine($"Toplam Bellek  : {inv.TotalRamMb:N0} MB");
        sb.AppendLine($"Aktif Kullanıcı: {inv.ActiveUser}");
        sb.AppendLine();
        sb.AppendLine("=== DİSKLER ===");
        foreach (var d in inv.Disks)
            sb.AppendLine($"  • {d.Name} ({d.FileSystem}) — {d.FreeGb:F1} GB boş / {d.TotalGb:F1} GB toplam (%{d.UsedPercent:F1} dolu)");

        sb.AppendLine();
        sb.AppendLine("=== AĞ ARAYÜZLERİ ===");
        foreach (var n in inv.NetworkInterfaces)
            sb.AppendLine($"  • {n.Name}: {n.IpAddress} (MAC: {n.MacAddress}) [{n.Status}]");

        sb.AppendLine();
        sb.AppendLine($"=== YÜKLÜ YAZILIMLAR ({inv.InstalledSoftware.Count}) ===");
        foreach (var s in inv.InstalledSoftware.Take(25))
            sb.AppendLine($"  • {s.Name} ({s.Version})");

        InventorySummaryText.Text = sb.ToString();
        InventoryMetaText.Text = $"{inv.Disks.Count} disk • {inv.NetworkInterfaces.Count} ağ arayüzü • {inv.InstalledSoftware.Count} yazılım";
    }

    private void SetConnectedVisuals(bool connected, string serverUrl)
    {
        ConnectButton.IsEnabled = !connected;
        DisconnectButton.IsEnabled = connected;
        StatusBadge.Background = new SolidColorBrush(Color.Parse(connected ? "#14532D" : "#422006"));
        StatusBadgeText.Foreground = new SolidColorBrush(Color.Parse(connected ? "#4ADE80" : "#FACC15"));
        StatusBadgeText.Text = connected ? "● Agent: BAĞLI" : "● Agent: BAĞLI DEĞİL";
        ConnectionTitleText.Text = connected ? "〰 Sistem Durumu: Bağlı (İyi)" : "〰 Sistem Durumu: Bağlantı Kesildi";
        ConnectionDetailText.Text = connected
            ? $"{serverUrl} adresine bağlı. Ajan çevrimiçi ve gerçek zamanlı envanter/telemetri gönderiyor."
            : "Sunucuya bağlanarak canlı envanter, güvenlik taraması ve uzak masaüstü erişimini etkinleştirin.";
    }

    private void SetFooter(string message) => FooterLogText.Text = $"[{DateTime.Now:HH:mm:ss}] {message}";

    private static string GeneratePassword()
    {
        const string chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var bytes = RandomNumberGenerator.GetBytes(8);
        return new string(bytes.Select(b => chars[b % chars.Length]).ToArray());
    }
}
