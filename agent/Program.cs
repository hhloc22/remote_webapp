using System;

using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR.Client;
using System.Linq;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using Microsoft.Win32;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Windows.Forms;
using Agent.Services;
using System.Net.NetworkInformation;
using OpenCvSharp;

namespace RemoteAgent

{
    class Program
    {
        private static readonly IntPtr DpiAwarePerMonitorV2 = new(-4);

        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        private static readonly object LiveViewLock = new();
        private static CancellationTokenSource? _liveViewCts;
        private static int _hdCaptureInProgress;
        private static readonly object WebcamStreamLock = new();
        private static CancellationTokenSource? _webcamStreamCts;
        private static int _hdWebcamCaptureInProgress;
        private static readonly object WebcamCaptureLock = new();
        private static VideoCapture? _webcamCapture;
        private static Mat? _latestWebcamFrame;
        private static long _latestWebcamFrameUnixMs;

        private sealed class InstalledApplication
        {
            public string Name { get; set; } = string.Empty;
            public string Version { get; set; } = string.Empty;
            public string Status { get; set; } = "Installed";
            public int? RunningPid { get; set; }
            public string ExecutablePath { get; set; } = string.Empty;
        }

        static readonly string MachineIdFilePath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "RemoteSupportAgent",
            "machine-id.txt");

        static string machineId = LoadOrCreateMachineId();
        static string machineName = $"{Environment.MachineName}";
        static string ip = GetLocalIPAddress();
        static KeyloggerService? _keyloggerService;

        static string LoadOrCreateMachineId()
        {
            try
            {
                if (File.Exists(MachineIdFilePath))
                {
                    var existing = File.ReadAllText(MachineIdFilePath).Trim();
                    if (Guid.TryParse(existing, out _))
                        return existing;
                }

                var dir = Path.GetDirectoryName(MachineIdFilePath);
                if (!string.IsNullOrWhiteSpace(dir))
                    Directory.CreateDirectory(dir);

                var seed = BuildStableMachineSeed();
                var newId = GuidFromSeed(seed).ToString();
                File.WriteAllText(MachineIdFilePath, newId);
                return newId;
            }
            catch
            {
                // Fallback deterministic ID to avoid creating a new machine each run.
                return GuidFromSeed(BuildStableMachineSeed()).ToString();
            }
        }

        static string BuildStableMachineSeed()
        {
            var mac = NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .Select(n => n.GetPhysicalAddress()?.ToString())
                .Where(s => !string.IsNullOrWhiteSpace(s))
                .OrderBy(s => s)
                .FirstOrDefault() ?? "no-mac";

            return $"{Environment.MachineName}|{Environment.OSVersion.VersionString}|{mac}";
        }

        static Guid GuidFromSeed(string seed)
        {
            var bytes = SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(seed));
            var guidBytes = new byte[16];
            Array.Copy(bytes, guidBytes, 16);
            return new Guid(guidBytes);
        }

        static string GetLocalIPAddress()
        {
            foreach (var ni in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus == System.Net.NetworkInformation.OperationalStatus.Up &&
                    ni.NetworkInterfaceType != System.Net.NetworkInformation.NetworkInterfaceType.Loopback)
                {
                    var ipProps = ni.GetIPProperties();
                    // Chỉ lấy interface có gateway (tức là có kết nối mạng)
                    if (ipProps.GatewayAddresses.Any(g => g.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork))
                    {
                        var ip = ipProps.UnicastAddresses
                            .FirstOrDefault(a => a.Address.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork);
                        if (ip != null)
                            return ip.Address.ToString();
                    }
                }
            }
            return "127.0.0.1";
        }

        static async Task Main(string[] args)
        {
            EnableHighDpiCapture();

            // Tạo thư mục chia sẻ cố định cạnh agent.exe (chỉ browse/download trong này)
            var sharedRoot = FileService.GetSharedRoot();
            Console.WriteLine($"[Agent] SharedFiles folder: {sharedRoot}");

            var connection = new HubConnectionBuilder()
                .WithUrl("http://Onlycol:5000/remotehub")
                .WithAutomaticReconnect()
                .Build();

            connection.On<string, string>("OnConnectRequested", async (reqMachineId, clientConnId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;

                Console.WriteLine($"[Agent] Connect requested for machine {reqMachineId} from client {clientConnId}");

                bool approved = await Task.Run(() => NotificationService.ShowConnectApprovalDialog(machineName));
                string reason = approved ? string.Empty : "Agent từ chối kết nối hoặc hết thời gian chờ.";

                try
                {
                    await connection.InvokeAsync("RespondToConnect", reqMachineId, clientConnId, approved, reason);
                    Console.WriteLine($"[Agent] Connect {(approved ? "approved" : "rejected")} for {reqMachineId}");
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] RespondToConnect error: {ex.Message}");
                }
            });

            // Handler: ListProcesses
            connection.On<string, string>("ListProcesses", async (requestId, replyToConnId) =>
            {
                try
                {
                    var processes = System.Diagnostics.Process.GetProcesses()
                        .OrderBy(p => p.ProcessName)
                        .Select(p => new {
                            Id = p.Id,
                            Name = p.ProcessName,
                            Memory = SafeGet(() => p.WorkingSet64),
                        })
                        .ToList();
                    // Trả về dạng object array (Memory là bytes)
                    await connection.InvokeAsync("OnProcessesListedHandler", requestId, replyToConnId, processes);
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] ListProcesses error: {ex.Message}");
                    await connection.InvokeAsync("OnProcessesListedHandler", requestId, replyToConnId, new object[0]);
                }
            });

            connection.On<string, string>("ListApplications", async (requestId, replyToConnId) =>
            {
                try
                {
                    var apps = GetInstalledApplications();
                    await connection.InvokeAsync("OnApplicationsListedHandler", requestId, replyToConnId, apps);
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] ListApplications error: {ex.Message}");
                    await connection.InvokeAsync("OnApplicationsListedHandler", requestId, replyToConnId, new object[0]);
                }
            });

            connection.On<string, string, string>("StartProcess", async (requestId, replyToConnId, filePath) =>
            {
                _ = Task.Run(() => NotificationService.ShowToast("Quản lý Processes", $"Client khởi động tiến trình: {System.IO.Path.GetFileName(filePath)}"));
                // Chạy trong Task riêng để tránh block SignalR handler
                _ = Task.Run(async () =>
                {
                    try
                    {
                        var startInfo = new System.Diagnostics.ProcessStartInfo
                        {
                            FileName = filePath,
                            UseShellExecute = false, // Thay đổi để tránh deadlock với UAC
                        };

                        var process = System.Diagnostics.Process.Start(startInfo);
                        var pid = process?.Id ?? 0;
                        await connection.InvokeAsync("OnProcessStartedHandler", requestId, replyToConnId, true, pid, string.Empty);
                    }
                    catch (Exception ex)
                    {
                        Console.WriteLine($"[Agent] StartProcess error: {ex.Message}");
                        try { await connection.InvokeAsync("OnProcessStartedHandler", requestId, replyToConnId, false, 0, ex.Message); }
                        catch { /* Ignore if connection is down */ }
                    }
                });
            });

            connection.On<string, string, int>("StopProcess", async (requestId, replyToConnId, pid) =>
            {
                _ = Task.Run(() => NotificationService.ShowToast("Quản lý Processes", $"Client đang dừng tiến trình PID: {pid}"));
                try
                {
                    var process = System.Diagnostics.Process.GetProcessById(pid);
                    process.Kill(true);
                    await connection.InvokeAsync("OnProcessStoppedHandler", requestId, replyToConnId, true, pid, string.Empty);
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] StopProcess error: {ex.Message}");
                    await connection.InvokeAsync("OnProcessStoppedHandler", requestId, replyToConnId, false, pid, ex.Message);
                }
            });

            connection.On<string, string, string>("StartApplication", async (requestId, replyToConnId, executablePath) =>
            {
                _ = Task.Run(() => NotificationService.ShowToast("Quản lý Applications", $"Client khởi động ứng dụng: {System.IO.Path.GetFileName(executablePath)}"));
                // Chạy trong Task riêng để tránh block SignalR handler
                _ = Task.Run(async () =>
                {
                    try
                    {
                        var startInfo = new System.Diagnostics.ProcessStartInfo
                        {
                            FileName = executablePath,
                            UseShellExecute = false, // Thay đổi để tránh deadlock với UAC
                        };

                        var process = System.Diagnostics.Process.Start(startInfo);
                        await connection.InvokeAsync("OnApplicationStartedHandler", requestId, replyToConnId, true, process?.Id ?? 0, string.Empty);
                    }
                    catch (Exception ex)
                    {
                        Console.WriteLine($"[Agent] StartApplication error: {ex.Message}");
                        try { await connection.InvokeAsync("OnApplicationStartedHandler", requestId, replyToConnId, false, 0, ex.Message); }
                        catch { /* Ignore if connection is down */ }
                    }
                });
            });

            connection.On<string, string, int>("StopApplication", async (requestId, replyToConnId, pid) =>
            {
                _ = Task.Run(() => NotificationService.ShowToast("Quản lý Applications", $"Client đang dừng ứng dụng PID: {pid}"));
                try
                {
                    var process = System.Diagnostics.Process.GetProcessById(pid);
                    process.Kill(true);
                    await connection.InvokeAsync("OnApplicationStoppedHandler", requestId, replyToConnId, true, pid, string.Empty);
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] StopApplication error: {ex.Message}");
                    await connection.InvokeAsync("OnApplicationStoppedHandler", requestId, replyToConnId, false, pid, ex.Message);
                }
            });

            connection.On<string>("StartLiveView", (reqMachineId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                _ = Task.Run(() => NotificationService.ShowToast("Ảnh màn hình", "Client đang bắt đầu xem màn hình trực tiếp"));
                lock (LiveViewLock)
                {
                    if (_liveViewCts != null && !_liveViewCts.IsCancellationRequested)
                    {
                        return;
                    }

                    _liveViewCts = new CancellationTokenSource();
                    _ = Task.Run(() => RunLiveViewLoopAsync(connection, machineId, _liveViewCts.Token));
                }
            });

            connection.On<string>("StopLiveView", (reqMachineId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                _ = Task.Run(() => NotificationService.ShowToast("Ảnh màn hình", "Client dừng xem màn hình trực tiếp"));
                lock (LiveViewLock)
                {
                    if (_liveViewCts == null)
                    {
                        return;
                    }

                    _liveViewCts.Cancel();
                    _liveViewCts.Dispose();
                    _liveViewCts = null;
                }
            });

            connection.On<string>("StartWebcamStream", (reqMachineId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                _ = Task.Run(() => NotificationService.ShowToast("Webcam", "Client đang theo dõi Webcam"));
                lock (WebcamStreamLock)
                {
                    if (_webcamStreamCts != null && !_webcamStreamCts.IsCancellationRequested)
                    {
                        return;
                    }

                    _webcamStreamCts = new CancellationTokenSource();
                    _ = Task.Run(() => RunWebcamStreamLoopAsync(connection, machineId, _webcamStreamCts.Token));
                }
            });

            connection.On<string>("StopWebcamStream", (reqMachineId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                _ = Task.Run(() => NotificationService.ShowToast("Webcam", "Client dừng theo dõi webcam"));
                lock (WebcamStreamLock)
                {
                    if (_webcamStreamCts == null)
                    {
                        return;
                    }

                    _webcamStreamCts.Cancel();
                    _webcamStreamCts.Dispose();
                    _webcamStreamCts = null;
                }

                ReleaseWebcamCapture();
            });

            // ── Keylogger ──────────────────────────────────────────────────
            connection.On<string>("StartKeylogger", (reqMachineId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;
                _ = Task.Run(() => NotificationService.ShowToast("Keylogger", "Client đang bắt đầu bật Keylogger"));
                if (_keyloggerService == null)
                {
                    _keyloggerService = new KeyloggerService(machineId, connection);
                    _keyloggerService.Start();
                }
            });

            connection.On<string>("StopKeylogger", (reqMachineId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;
                _ = Task.Run(() => NotificationService.ShowToast("Keylogger", "Client đang dừng Keylogger"));
                _keyloggerService?.Stop();
                _keyloggerService?.Dispose();
                _keyloggerService = null;
            });

            // ── File Browser ───────────────────────────────────────────────
            var _fileService = new Agent.Services.FileService();
            var _systemService = new Agent.Services.SystemService();

            // ── System info + power control ───────────────────────────────
            connection.On<string, string>("GetSystemInfo", async (reqMachineId, requestId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;

                try
                {
                    var info = await _systemService.GetSystemInfoAsync(ip);
                    await connection.InvokeAsync("OnSystemInfoHandler", machineId, requestId, info);
                }
                catch (Exception ex)
                {
                    await connection.InvokeAsync("OnSystemInfoHandler", machineId, requestId, new { error = ex.Message });
                }
            });

            connection.On<string, string>("RestartMachine", async (reqMachineId, requestId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;

                _ = Task.Run(async () =>
                {
                    try
                    {
                        bool proceed = await Task.Run(() => NotificationService.ShowPowerActionDialog("Restart", 30));
                        if (proceed)
                        {
                            await connection.InvokeAsync("OnSystemCommandResultHandler", machineId, requestId, "restart", true, "Restart được xác nhận bởi người dùng");
                            await Task.Delay(500);
                            await _systemService.RestartAsync();
                        }
                        else
                        {
                            await connection.InvokeAsync("OnSystemCommandResultHandler", machineId, requestId, "restart", false, "Agent từ chối lệnh Restart");
                        }
                    }
                    catch (Exception ex)
                    {
                        try { await connection.InvokeAsync("OnSystemCommandResultHandler", machineId, requestId, "restart", false, ex.Message); } catch { }
                    }
                });
            });

            connection.On<string, string>("ShutdownMachine", async (reqMachineId, requestId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;

                _ = Task.Run(async () =>
                {
                    try
                    {
                        bool proceed = await Task.Run(() => NotificationService.ShowPowerActionDialog("Shutdown", 30));
                        if (proceed)
                        {
                            await connection.InvokeAsync("OnSystemCommandResultHandler", machineId, requestId, "shutdown", true, "Shutdown được xác nhận bởi người dùng");
                            await Task.Delay(500);
                            await _systemService.ShutdownAsync();
                        }
                        else
                        {
                            await connection.InvokeAsync("OnSystemCommandResultHandler", machineId, requestId, "shutdown", false, "Agent từ chối lệnh Shutdown");
                        }
                    }
                    catch (Exception ex)
                    {
                        try { await connection.InvokeAsync("OnSystemCommandResultHandler", machineId, requestId, "shutdown", false, ex.Message); } catch { }
                    }
                });
            });

            connection.On<string, string, string>("BrowseDirectory", async (reqMachineId, requestId, path) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;
                try
                {
                    var result = await _fileService.BrowseDirectoryAsync(path);
                    var json   = System.Text.Json.JsonSerializer.Serialize(result);
                    await connection.InvokeAsync("OnDirectoryListed", machineId, requestId, json);
                }
                catch (Exception ex)
                {
                    var errJson = System.Text.Json.JsonSerializer.Serialize(new { error = ex.Message, path });
                    await connection.InvokeAsync("OnDirectoryListed", machineId, requestId, errJson);
                }
            });

            // ── Chunked File Download ──────────────────────────────────────
            connection.On<string, string, string, string>("StartFileDownload", async (reqMachineId, requestId, targetConnId, filePath) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                    return;
                _ = Task.Run(() => NotificationService.ShowToast("Download File", $"Client đang tải file: {System.IO.Path.GetFileName(filePath)}"));
                _ = Task.Run(() => _fileService.StreamFileAsync(filePath, machineId, requestId, targetConnId, connection));
            });

            connection.On<string, string>("RequestHdScreenshot", async (reqMachineId, targetClientConnId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                _ = Task.Run(() => NotificationService.ShowToast("Ảnh màn hình", "Client đang chụp ảnh màn hình"));
                Interlocked.Exchange(ref _hdCaptureInProgress, 1);
                try
                {
                    var imageBytes = CaptureScreenPng(out var width, out var height);
                    await connection.InvokeAsync(
                        "PublishHdScreenshot",
                        machineId,
                        targetClientConnId,
                        imageBytes,
                        "image/png",
                        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                    );
                    Console.WriteLine($"[Agent] HD screenshot sent ({width}x{height})");
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] RequestHdScreenshot error: {ex.Message}");
                }
                finally
                {
                    Interlocked.Exchange(ref _hdCaptureInProgress, 0);
                }
            });

            connection.On<string, string>("RequestHdWebcamSnapshot", async (reqMachineId, targetClientConnId) =>
            {
                if (!string.Equals(reqMachineId, machineId, StringComparison.OrdinalIgnoreCase))
                {
                    return;
                }

                _ = Task.Run(() => NotificationService.ShowToast("Webcam", "Client đang chụp ảnh webcam"));
                Interlocked.Exchange(ref _hdWebcamCaptureInProgress, 1);
                try
                {
                    var imageBytes = CaptureWebcamSnapshotJpeg(90L, out var width, out var height);
                    await connection.InvokeAsync(
                        "PublishHdWebcamSnapshot",
                        machineId,
                        targetClientConnId,
                        imageBytes,
                        "image/jpeg",
                        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                    );
                    Console.WriteLine($"[Agent] HD webcam snapshot sent ({width}x{height})");
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] RequestHdWebcamSnapshot error: {ex.Message}");
                }
                finally
                {
                    Interlocked.Exchange(ref _hdWebcamCaptureInProgress, 0);
                }
            });

            // ── Connection state handlers ─────────────────────────────────────
            connection.Closed += async (error) =>
            {
                Console.WriteLine($"[Agent] Connection closed: {error?.Message ?? "unknown"}");
                // WithAutomaticReconnect sẽ tự động reconnect, không cần làm gì thêm
                await Task.CompletedTask;
            };

            connection.Reconnecting += (error) =>
            {
                Console.WriteLine($"[Agent] Reconnecting... {error?.Message ?? ""}");
                return Task.CompletedTask;
            };

            // Re-register machine and heartbeat will resume automatically after reconnect
            connection.Reconnected += async (connectionId) =>
            {
                Console.WriteLine("[Agent] Reconnected to server. Re-registering machine...");
                try
                {
                    await connection.InvokeAsync("RegisterMachine", machineId, machineName, ip);
                    Console.WriteLine($"[Agent] Re-registered as {machineName} ({machineId})");
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] Re-register error after reconnect: {ex.Message}");
                }
            };

            await connection.StartAsync();
            Console.WriteLine("[Agent] Connected to server.");

            // Đăng ký máy
            await connection.InvokeAsync("RegisterMachine", machineId, machineName, ip);
            Console.WriteLine($"[Agent] Registered as {machineName} ({machineId})");

            // Gửi heartbeat mỗi 5 giây — crash-resistant: lỗi 1 lần không dừng vòng lặp
            var cts = new CancellationTokenSource();
            var heartbeatTask = Task.Run(async () =>
            {
                while (!cts.Token.IsCancellationRequested)
                {
                    try
                    {
                        Console.WriteLine($"[Agent] Connection state: {connection.State}");
                        if (connection.State == Microsoft.AspNetCore.SignalR.Client.HubConnectionState.Connected)
                        {
                            await connection.InvokeAsync("SendHeartbeat", machineId, machineName, ip, cts.Token);
                            Console.WriteLine($"[Agent] Heartbeat sent at {DateTime.Now}");
                            Console.Out.Flush();
                        }
                    }
                    catch (Exception ex)
                    {
                        Console.WriteLine($"[Agent] Heartbeat skipped: {ex.Message}");
                    }

                    try { await Task.Delay(5000, cts.Token); }
                    catch (TaskCanceledException) { break; }
                }
            });

            // Thay vì dùng Console.ReadLine() blocking, dùng CancelKeyPress để thoát an toàn
            Console.CancelKeyPress += (sender, e) =>
            {
                e.Cancel = true; // Ngăn chặn terminate app ngay lập tức
                cts.Cancel();
            };

            Console.WriteLine("[Agent] Press Ctrl+C to exit...");
            
            // Đợi cancellation token bị cancel (bằng Ctrl+C)
            try { await Task.Delay(Timeout.Infinite, cts.Token); }
            catch (TaskCanceledException) { }

            _keyloggerService?.Stop();
            _keyloggerService?.Dispose();

            lock (LiveViewLock)
            {
                if (_liveViewCts != null)
                {
                    _liveViewCts.Cancel();
                    _liveViewCts.Dispose();
                    _liveViewCts = null;
                }
            }

            lock (WebcamStreamLock)
            {
                if (_webcamStreamCts != null)
                {
                    _webcamStreamCts.Cancel();
                    _webcamStreamCts.Dispose();
                    _webcamStreamCts = null;
                }
            }

            ReleaseWebcamCapture();

            await connection.StopAsync();
        }

        static async Task RunLiveViewLoopAsync(HubConnection connection, string currentMachineId, CancellationToken cancellationToken)
        {
            byte[]? previousHash = null;

            while (!cancellationToken.IsCancellationRequested)
            {
                try
                {
                    if (Volatile.Read(ref _hdCaptureInProgress) == 1)
                    {
                        await Task.Delay(30, cancellationToken);
                        continue;
                    }

                    var frameBytes = CaptureScreenJpeg(72L, out var width, out var height);
                    var currentHash = SHA256.HashData(frameBytes);

                    if (previousHash == null || !currentHash.SequenceEqual(previousHash))
                    {
                        previousHash = currentHash;
                        await connection.InvokeAsync(
                            "PublishLiveFrame",
                            currentMachineId,
                            frameBytes,
                            width,
                            height,
                            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                        );
                    }
                }
                catch (TaskCanceledException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] Live view error: {ex.Message}");
                }

                try
                {
                    await Task.Delay(100, cancellationToken);
                }
                catch (TaskCanceledException)
                {
                    break;
                }
            }
        }

        static async Task RunWebcamStreamLoopAsync(HubConnection connection, string currentMachineId, CancellationToken cancellationToken)
        {
            EnsureWebcamCaptureOpened(1280, 720);

            while (!cancellationToken.IsCancellationRequested)
            {
                try
                {
                    var frameBytes = CaptureWebcamJpeg(76L, 1280, 720, out var width, out var height);
                    await connection.InvokeAsync(
                        "PublishWebcamFrame",
                        currentMachineId,
                        frameBytes,
                        width,
                        height,
                        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                    );
                }
                catch (TaskCanceledException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[Agent] Webcam stream error: {ex.Message}");
                }

                try
                {
                    await Task.Delay(40, cancellationToken);
                }
                catch (TaskCanceledException)
                {
                    break;
                }
            }

            ReleaseWebcamCapture();
        }

        static byte[] CaptureScreenPng(out int width, out int height)
        {
            using var bmp = CaptureScreenBitmap(out width, out height);
            using var ms = new MemoryStream();
            bmp.Save(ms, ImageFormat.Png);
            return ms.ToArray();
        }

        static byte[] CaptureScreenJpeg(long quality, out int width, out int height)
        {
            using var original = CaptureScreenBitmap(out width, out height);
            using var bmp = ResizeForLiveStream(original, 1920, 1080);
            using var ms = new MemoryStream();

            var jpegEncoder = GetEncoder(ImageFormat.Jpeg);
            if (jpegEncoder == null)
            {
                bmp.Save(ms, ImageFormat.Jpeg);
                return ms.ToArray();
            }

            using var encoderParams = new EncoderParameters(1);
            encoderParams.Param[0] = new EncoderParameter(Encoder.Quality, quality);
            bmp.Save(ms, jpegEncoder, encoderParams);
            return ms.ToArray();
        }

        static Bitmap ResizeForLiveStream(Bitmap source, int maxWidth, int maxHeight)
        {
            var widthScale = maxWidth / (double)source.Width;
            var heightScale = maxHeight / (double)source.Height;
            var scale = Math.Min(1d, Math.Min(widthScale, heightScale));

            if (Math.Abs(scale - 1d) < 0.0001d)
            {
                return (Bitmap)source.Clone();
            }

            var targetWidth = (int)Math.Round(source.Width * scale);
            var targetHeight = (int)Math.Round(source.Height * scale);

            var resized = new Bitmap(targetWidth, targetHeight);
            using (var graphics = Graphics.FromImage(resized))
            {
                graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
                graphics.CompositingQuality = CompositingQuality.HighSpeed;
                graphics.SmoothingMode = SmoothingMode.HighSpeed;
                graphics.PixelOffsetMode = PixelOffsetMode.HighSpeed;
                graphics.DrawImage(source, 0, 0, targetWidth, targetHeight);
            }

            return resized;
        }

        static void EnableHighDpiCapture()
        {
            try
            {
                if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                {
                    return;
                }

                // Use physical pixels instead of scaled logical coordinates (fixes 125%/150% DPI cropping).
                if (!SetProcessDpiAwarenessContext(DpiAwarePerMonitorV2))
                {
                    SetProcessDPIAware();
                }
            }
            catch
            {
                // Ignore DPI initialization failures and keep best-effort capture.
            }
        }

        static Bitmap CaptureScreenBitmap(out int width, out int height)
        {
            if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                throw new PlatformNotSupportedException("Screen capture only supported on Windows");
            }

            var screen = Screen.PrimaryScreen ?? throw new InvalidOperationException("Primary screen not available");
            var bounds = screen.Bounds;
            width = bounds.Width;
            height = bounds.Height;

            var bmp = new Bitmap(bounds.Width, bounds.Height);
            using (var graphics = Graphics.FromImage(bmp))
            {
                graphics.CopyFromScreen(bounds.Location, System.Drawing.Point.Empty, bounds.Size);
            }

            return bmp;
        }

        static byte[] CaptureWebcamSnapshotJpeg(long quality, out int width, out int height)
        {
            using var frame = GetLatestWebcamFrameClone(maxAgeMs: 1000) ?? CaptureWebcamFrame(1280, 720);
            if (frame.Empty())
            {
                throw new InvalidOperationException("Webcam frame is empty");
            }

            width = frame.Width;
            height = frame.Height;
            var qualityParam = new[] { new ImageEncodingParam(ImwriteFlags.JpegQuality, (int)quality) };
            Cv2.ImEncode(".jpg", frame, out byte[] data, qualityParam);
            return data;
        }

        static byte[] CaptureWebcamJpeg(long quality, int maxWidth, int maxHeight, out int width, out int height)
        {
            using var frame = CaptureWebcamFrame(1280, 720);
            if (frame.Empty())
            {
                throw new InvalidOperationException("Webcam frame is empty");
            }

            using var resized = ResizeWebcamFrame(frame, maxWidth, maxHeight);
            width = resized.Width;
            height = resized.Height;

            var qualityParam = new[] { new ImageEncodingParam(ImwriteFlags.JpegQuality, (int)quality) };
            Cv2.ImEncode(".jpg", resized, out byte[] data, qualityParam);
            return data;
        }

        static Mat CaptureWebcamFrame(int preferredWidth, int preferredHeight)
        {
            lock (WebcamCaptureLock)
            {
                EnsureWebcamCaptureOpenedUnsafe(preferredWidth, preferredHeight);

                var frame = new Mat();
                for (var i = 0; i < 5; i++)
                {
                    if (_webcamCapture != null && _webcamCapture.Read(frame) && !frame.Empty())
                    {
                        _latestWebcamFrame?.Dispose();
                        _latestWebcamFrame = frame.Clone();
                        _latestWebcamFrameUnixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                        return frame;
                    }

                    Thread.Sleep(12);
                }

                frame.Dispose();
                throw new InvalidOperationException("Failed to read webcam frame");
            }
        }

        static Mat? GetLatestWebcamFrameClone(int maxAgeMs)
        {
            lock (WebcamCaptureLock)
            {
                if (_latestWebcamFrame == null || _latestWebcamFrame.Empty())
                {
                    return null;
                }

                var ageMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - _latestWebcamFrameUnixMs;
                if (ageMs > maxAgeMs)
                {
                    return null;
                }

                return _latestWebcamFrame.Clone();
            }
        }

        static void EnsureWebcamCaptureOpened(int preferredWidth, int preferredHeight)
        {
            lock (WebcamCaptureLock)
            {
                EnsureWebcamCaptureOpenedUnsafe(preferredWidth, preferredHeight);
            }
        }

        static void EnsureWebcamCaptureOpenedUnsafe(int preferredWidth, int preferredHeight)
        {
            if (_webcamCapture != null && _webcamCapture.IsOpened())
            {
                return;
            }

            _webcamCapture?.Release();
            _webcamCapture?.Dispose();
            _webcamCapture = null;

            var capture = new VideoCapture(0, VideoCaptureAPIs.DSHOW);
            if (!capture.IsOpened())
            {
                capture.Open(0);
            }

            if (!capture.IsOpened())
            {
                capture.Dispose();
                throw new InvalidOperationException("No webcam device available");
            }

            capture.Set(VideoCaptureProperties.FrameWidth, preferredWidth);
            capture.Set(VideoCaptureProperties.FrameHeight, preferredHeight);
            capture.Set(VideoCaptureProperties.Fps, 30);

            using var warmup = new Mat();
            for (var i = 0; i < 10; i++)
            {
                capture.Read(warmup);
                Thread.Sleep(10);
            }

            _webcamCapture = capture;
        }

        static void ReleaseWebcamCapture()
        {
            lock (WebcamCaptureLock)
            {
                _latestWebcamFrame?.Dispose();
                _latestWebcamFrame = null;
                _latestWebcamFrameUnixMs = 0;

                if (_webcamCapture != null)
                {
                    _webcamCapture.Release();
                    _webcamCapture.Dispose();
                    _webcamCapture = null;
                }
            }
        }

        static Mat ResizeWebcamFrame(Mat source, int maxWidth, int maxHeight)
        {
            var widthScale = maxWidth / (double)source.Width;
            var heightScale = maxHeight / (double)source.Height;
            var scale = Math.Min(1d, Math.Min(widthScale, heightScale));

            if (Math.Abs(scale - 1d) < 0.0001d)
            {
                return source.Clone();
            }

            var targetWidth = Math.Max(1, (int)Math.Round(source.Width * scale));
            var targetHeight = Math.Max(1, (int)Math.Round(source.Height * scale));
            var resized = new Mat();
            Cv2.Resize(source, resized, new OpenCvSharp.Size(targetWidth, targetHeight), 0, 0, InterpolationFlags.Area);
            return resized;
        }

        static ImageCodecInfo? GetEncoder(ImageFormat format)
        {
            return ImageCodecInfo.GetImageDecoders().FirstOrDefault(codec => codec.FormatID == format.Guid);
        }

        // Helper để lấy giá trị an toàn
        static T SafeGet<T>(Func<T> getter)
        {
            try { return getter(); } catch { return default(T); }
        }

        static List<object> GetInstalledApplications()
        {
            var apps = new Dictionary<string, InstalledApplication>(StringComparer.OrdinalIgnoreCase);
            var runningProcesses = System.Diagnostics.Process.GetProcesses();

            foreach (var key in GetUninstallRoots())
            {
                foreach (var app in ReadApplicationsFromRegistry(key))
                {
                    if (string.IsNullOrWhiteSpace(app.Name))
                    {
                        continue;
                    }

                    if (!apps.TryGetValue(app.Name, out var existing))
                    {
                        apps[app.Name] = app;
                        existing = app;
                    }
                    else
                    {
                        if (string.IsNullOrWhiteSpace(existing.Version) && !string.IsNullOrWhiteSpace(app.Version))
                        {
                            existing.Version = app.Version;
                        }
                        if (string.IsNullOrWhiteSpace(existing.ExecutablePath) && !string.IsNullOrWhiteSpace(app.ExecutablePath))
                        {
                            existing.ExecutablePath = app.ExecutablePath;
                        }
                    }
                }
            }

            foreach (var app in apps.Values)
            {
                var running = FindRunningProcessForApp(app, runningProcesses);
                if (running != null)
                {
                    app.Status = "Running";
                    app.RunningPid = running.Id;
                }
            }

            // Thêm các app hệ thống từ System32
            foreach (var systemApp in GetSystemApps())
            {
                if (!apps.ContainsKey(systemApp.Name))
                {
                    apps[systemApp.Name] = systemApp;
                }
            }

            return apps.Values
                .OrderBy(a => a.Name)
                .Select(a => (object)new
                {
                    a.Name,
                    a.Version,
                    a.Status,
                    a.RunningPid,
                    a.ExecutablePath,
                })
                .ToList();
        }

        // Lấy các app hệ thống từ System32
        static List<InstalledApplication> GetSystemApps()
        {
            var systemApps = new List<InstalledApplication>();
            var system32Path = Environment.GetFolderPath(Environment.SpecialFolder.System);
            
            // Danh sách các app hệ thống phổ biến
            var systemExes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                { "notepad.exe", "Notepad" },
                { "calc.exe", "Calculator" },
                { "mspaint.exe", "Paint" },
                { "cmd.exe", "Command Prompt" },
                { "powershell.exe", "PowerShell" },
                { "explorer.exe", "File Explorer" },
                { "taskmgr.exe", "Task Manager" },
                { "control.exe", "Control Panel" },
                { "snippingtool.exe", "Snipping Tool" },
                { "wmplayer.exe", "Windows Media Player" },
                { "wordpad.exe", "WordPad" },
                { "mstsc.exe", "Remote Desktop Connection" },
                { "regedit.exe", "Registry Editor" },
                { "devmgmt.msc", "Device Manager" },
                { "diskmgmt.msc", "Disk Management" },
                { "compmgmt.msc", "Computer Management" },
                { "services.msc", "Services" },
                { "eventvwr.msc", "Event Viewer" },
                { "ncpa.cpl", "Network Connections" },
                { "firewall.cpl", "Windows Firewall" },
            };

            var runningProcesses = System.Diagnostics.Process.GetProcesses();

            foreach (var exe in systemExes)
            {
                var fullPath = Path.Combine(system32Path, exe.Key);
                if (File.Exists(fullPath))
                {
                    var app = new InstalledApplication
                    {
                        Name = exe.Value,
                        Version = "",
                        Status = "Installed",
                        ExecutablePath = fullPath
                    };

                    // Kiểm tra xem app có đang chạy không
                    var exeName = Path.GetFileNameWithoutExtension(exe.Key);
                    var running = runningProcesses.FirstOrDefault(p => 
                        p.ProcessName.Equals(exeName, StringComparison.OrdinalIgnoreCase));
                    
                    if (running != null)
                    {
                        app.Status = "Running";
                        app.RunningPid = running.Id;
                    }

                    systemApps.Add(app);
                }
            }

            return systemApps;
        }

        static IEnumerable<RegistryKey> GetUninstallRoots()
        {
            var keys = new List<RegistryKey?>
            {
                Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
                Registry.LocalMachine.OpenSubKey(@"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
                Registry.CurrentUser.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            };

            return keys.Where(k => k != null)!;
        }

        static IEnumerable<InstalledApplication> ReadApplicationsFromRegistry(RegistryKey root)
        {
            foreach (var subKeyName in root.GetSubKeyNames())
            {
                using var subKey = root.OpenSubKey(subKeyName);
                if (subKey == null)
                {
                    continue;
                }

                var displayName = Convert.ToString(subKey.GetValue("DisplayName")) ?? string.Empty;
                if (string.IsNullOrWhiteSpace(displayName))
                {
                    continue;
                }

                yield return new InstalledApplication
                {
                    Name = displayName.Trim(),
                    Version = (Convert.ToString(subKey.GetValue("DisplayVersion")) ?? string.Empty).Trim(),
                    ExecutablePath = ResolveExecutablePath(subKey),
                };
            }
        }

        static string ResolveExecutablePath(RegistryKey subKey)
        {
            var displayIcon = (Convert.ToString(subKey.GetValue("DisplayIcon")) ?? string.Empty).Trim('"');
            if (!string.IsNullOrWhiteSpace(displayIcon))
            {
                var iconPath = displayIcon.Split(',')[0].Trim();
                if (System.IO.File.Exists(iconPath))
                {
                    return iconPath;
                }
            }

            var installLocation = (Convert.ToString(subKey.GetValue("InstallLocation")) ?? string.Empty).Trim('"');
            if (!string.IsNullOrWhiteSpace(installLocation) && System.IO.Directory.Exists(installLocation))
            {
                var exe = System.IO.Directory.GetFiles(installLocation, "*.exe").FirstOrDefault();
                if (!string.IsNullOrWhiteSpace(exe))
                {
                    return exe;
                }
            }

            return string.Empty;
        }

        static System.Diagnostics.Process? FindRunningProcessForApp(InstalledApplication app, IEnumerable<System.Diagnostics.Process> runningProcesses)
        {
            var appName = NormalizeName(app.Name);
            var executableName = string.IsNullOrWhiteSpace(app.ExecutablePath)
                ? string.Empty
                : NormalizeName(System.IO.Path.GetFileNameWithoutExtension(app.ExecutablePath));

            return runningProcesses.FirstOrDefault(process =>
            {
                var processName = NormalizeName(process.ProcessName);
                return processName == executableName ||
                       (!string.IsNullOrWhiteSpace(appName) && (appName.Contains(processName) || processName.Contains(appName)));
            });
        }

        static string NormalizeName(string value)
        {
            return new string((value ?? string.Empty)
                .ToLowerInvariant()
                .Where(char.IsLetterOrDigit)
                .ToArray());
        }
    }
}