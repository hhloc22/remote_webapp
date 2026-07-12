using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using RemoteSupport.Models;
using RemoteSupport.Services;

namespace RemoteSupport.Hubs
{
    public class RemoteHub : Hub
    {
        // Maps
        public static ConcurrentDictionary<string, string> MachineConnections = new();
        public static ConcurrentDictionary<string, (string client, string agent)> SessionConnections = new();
        private static readonly ConcurrentDictionary<string, ConcurrentDictionary<string, byte>> MachineViewers = new();
        private static readonly ConcurrentDictionary<string, ConcurrentDictionary<string, byte>> ViewerMachines = new();
        private static readonly ConcurrentDictionary<string, ConcurrentDictionary<string, byte>> MachineWebcamViewers = new();
        private static readonly ConcurrentDictionary<string, ConcurrentDictionary<string, byte>> ViewerWebcamMachines = new();

        // Sự kiện cho AgentController
        public static event Action<string, string, object> OnProcessesListed;
        public static event Action<string, string, object> OnApplicationsListed;
        public static event Action<string, string, bool, int, string> OnProcessStarted;
        public static event Action<string, string, bool, int, string> OnProcessStopped;
        public static event Action<string, string, bool, int, string> OnApplicationStarted;
        public static event Action<string, string, bool, int, string> OnApplicationStopped;
        public static event Action<string, string, object> OnSystemInfoReceived;
        public static event Action<string, string, string, bool, string> OnSystemCommandResultReceived;

        // File browser / chunked download events
        public static event Action<string, string, string> OnDirectoryListedEvent;
        public static event Action<string, string, string, int, int, string, string, long> OnFileChunkEvent;
        public static event Action<string, string, string, string> OnFileChunkErrorEvent;

        private readonly MachineService _machineService;
        private readonly SessionService _sessionService;
        private readonly KeyLogService _keyLogService;
        private readonly LogService _logService;

        public RemoteHub(MachineService machineService, SessionService sessionService, KeyLogService keyLogService, LogService logService)
        {
            _machineService = machineService;
            _sessionService = sessionService;
            _keyLogService  = keyLogService;
            _logService     = logService;
        }

        // Log action if the caller is an authenticated user (not an agent)
        private void TryLog(string machineId, string actionName, string details = "")
        {
            var userIdStr = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);
            if (!int.TryParse(userIdStr, out var uid)) return;
            var now = DateTime.UtcNow;
            _logService.Add(new Log { UserId = uid, AgentId = machineId, ActionName = actionName, Details = details, Start = now, End = now });
        }
        // Agent trả về danh sách process
        public async Task OnProcessesListedHandler(string requestId, string replyToConnId, object processes)
        {
            OnProcessesListed?.Invoke(requestId, replyToConnId, processes);
            await Task.CompletedTask;
        }

        public async Task OnApplicationsListedHandler(string requestId, string replyToConnId, object applications)
        {
            OnApplicationsListed?.Invoke(requestId, replyToConnId, applications);
            await Task.CompletedTask;
        }

        public async Task OnProcessStartedHandler(string requestId, string replyToConnId, bool success, int pid, string error)
        {
            OnProcessStarted?.Invoke(requestId, replyToConnId, success, pid, error);
            await Task.CompletedTask;
        }

        public async Task OnProcessStoppedHandler(string requestId, string replyToConnId, bool success, int pid, string error)
        {
            OnProcessStopped?.Invoke(requestId, replyToConnId, success, pid, error);
            await Task.CompletedTask;
        }

        public async Task OnApplicationStartedHandler(string requestId, string replyToConnId, bool success, int pid, string error)
        {
            OnApplicationStarted?.Invoke(requestId, replyToConnId, success, pid, error);
            await Task.CompletedTask;
        }

        public async Task OnApplicationStoppedHandler(string requestId, string replyToConnId, bool success, int pid, string error)
        {
            OnApplicationStopped?.Invoke(requestId, replyToConnId, success, pid, error);
            await Task.CompletedTask;
        }

        public async Task OnSystemInfoHandler(string machineId, string requestId, object systemInfo)
        {
            OnSystemInfoReceived?.Invoke(machineId, requestId, systemInfo);
            await Task.CompletedTask;
        }

        public async Task OnSystemCommandResultHandler(string machineId, string requestId, string command, bool success, string message)
        {
            OnSystemCommandResultReceived?.Invoke(machineId, requestId, command, success, message);
            await Task.CompletedTask;
        }

        // Agent registers machine
        public async Task RegisterMachine(string machineId, string name, string ip)
        {
            MachineConnections[machineId] = Context.ConnectionId;
            var machine = _machineService.GetById(machineId) ?? new Machine
            {
                Id = machineId,
                Name = name,
                IpAddress = ip,
                IsOnline = true,
                LastSeen = DateTime.UtcNow
            };
            machine.IsOnline = true;
            machine.LastSeen = DateTime.UtcNow;
            _machineService.Add(machine);

            await Clients.All.SendAsync("OnMachineStatusChanged", machineId, true);
        }

        // Agent sends heartbeat
        public async Task SendHeartbeat(string machineId, string? name = null, string? ip = null)
        {
            _machineService.UpdateLastSeen(machineId, name, ip);
            await Clients.All.SendAsync("OnMachineStatusChanged", machineId, true);
            await Task.CompletedTask;
        }

        // Client requests connect
        public async Task RequestConnect(string machineId)
        {
            if (MachineConnections.TryGetValue(machineId, out var agentConnId))
            {
                await Clients.Client(agentConnId).SendAsync("OnConnectRequested", machineId, Context.ConnectionId);
            }
        }

        // Agent responds to a connect request (approved or rejected)
        public async Task RespondToConnect(string machineId, string clientConnId, bool approved, string reason)
        {
            if (approved)
                await Clients.Client(clientConnId).SendAsync("OnConnectApproved", machineId);
            else
                await Clients.Client(clientConnId).SendAsync("OnConnectRejected", machineId,
                    string.IsNullOrWhiteSpace(reason) ? "Agent từ chối kết nối." : reason);
        }

        public async Task StartLiveView(string machineId)
        {
            if (!MachineConnections.TryGetValue(machineId, out var agentConnId))
                throw new HubException("Agent not online");

            TryLog(machineId, "StartLiveView");
            var viewers = MachineViewers.GetOrAdd(machineId, _ => new ConcurrentDictionary<string, byte>());
            viewers[Context.ConnectionId] = 0;

            var subscribedMachines = ViewerMachines.GetOrAdd(Context.ConnectionId, _ => new ConcurrentDictionary<string, byte>());
            subscribedMachines[machineId] = 0;

            if (viewers.Count == 1)
            {
                await Clients.Client(agentConnId).SendAsync("StartLiveView", machineId);
            }
        }

        public async Task StopLiveView(string machineId)
        {
            TryLog(machineId, "StopLiveView");
            await RemoveViewerFromMachineAsync(machineId, Context.ConnectionId);
        }

        public async Task RequestHdScreenshot(string machineId)
        {
            if (!MachineConnections.TryGetValue(machineId, out var agentConnId))
                throw new HubException("Agent not online");

            TryLog(machineId, "HdScreenshot");
            await Clients.Client(agentConnId).SendAsync("RequestHdScreenshot", machineId, Context.ConnectionId);
        }

        public async Task PublishLiveFrame(string machineId, byte[] frameBytes, int width, int height, long timestampUnixMs)
        {
            if (frameBytes == null || frameBytes.Length == 0)
                return;

            if (!MachineViewers.TryGetValue(machineId, out var viewers) || viewers.IsEmpty)
                return;

            var viewerIds = viewers.Keys.ToArray();
            if (viewerIds.Length == 0)
                return;

            await Clients.Clients(viewerIds).SendAsync("OnLiveFrame", machineId, frameBytes, width, height, timestampUnixMs);
        }

        public async Task PublishHdScreenshot(string machineId, string targetClientConnectionId, byte[] imageBytes, string contentType, long timestampUnixMs)
        {
            if (string.IsNullOrWhiteSpace(targetClientConnectionId))
                return;
            if (imageBytes == null || imageBytes.Length == 0)
                return;

            await Clients.Client(targetClientConnectionId).SendAsync(
                "OnHdScreenshot",
                machineId,
                imageBytes,
                string.IsNullOrWhiteSpace(contentType) ? "image/png" : contentType,
                timestampUnixMs
            );
        }

        public async Task StartWebcamStream(string machineId)
        {
            if (!MachineConnections.TryGetValue(machineId, out var agentConnId))
                throw new HubException("Agent not online");

            TryLog(machineId, "StartWebcamStream");
            var viewers = MachineWebcamViewers.GetOrAdd(machineId, _ => new ConcurrentDictionary<string, byte>());
            viewers[Context.ConnectionId] = 0;

            var subscribedMachines = ViewerWebcamMachines.GetOrAdd(Context.ConnectionId, _ => new ConcurrentDictionary<string, byte>());
            subscribedMachines[machineId] = 0;

            if (viewers.Count == 1)
            {
                await Clients.Client(agentConnId).SendAsync("StartWebcamStream", machineId);
            }
        }

        public async Task StopWebcamStream(string machineId)
        {
            TryLog(machineId, "StopWebcamStream");
            await RemoveWebcamViewerFromMachineAsync(machineId, Context.ConnectionId);
        }

        public async Task RequestHdWebcamSnapshot(string machineId)
        {
            if (!MachineConnections.TryGetValue(machineId, out var agentConnId))
                throw new HubException("Agent not online");

            TryLog(machineId, "WebcamSnapshot");
            await Clients.Client(agentConnId).SendAsync("RequestHdWebcamSnapshot", machineId, Context.ConnectionId);
        }

        public async Task PublishWebcamFrame(string machineId, byte[] frameBytes, int width, int height, long timestampUnixMs)
        {
            if (frameBytes == null || frameBytes.Length == 0)
                return;

            if (!MachineWebcamViewers.TryGetValue(machineId, out var viewers) || viewers.IsEmpty)
                return;

            var viewerIds = viewers.Keys.ToArray();
            if (viewerIds.Length == 0)
                return;

            await Clients.Clients(viewerIds).SendAsync("OnWebcamFrame", machineId, frameBytes, width, height, timestampUnixMs);
        }

        public async Task PublishHdWebcamSnapshot(string machineId, string targetClientConnectionId, byte[] imageBytes, string contentType, long timestampUnixMs)
        {
            if (string.IsNullOrWhiteSpace(targetClientConnectionId))
                return;
            if (imageBytes == null || imageBytes.Length == 0)
                return;

            await Clients.Client(targetClientConnectionId).SendAsync(
                "OnHdWebcamSnapshot",
                machineId,
                imageBytes,
                string.IsNullOrWhiteSpace(contentType) ? "image/jpeg" : contentType,
                timestampUnixMs
            );
        }

        // Agent pushes a keylog entry; backend stores it and broadcasts to all admin clients
        public async Task PublishKeyLog(string machineId, string keyLogJson)
        {
            if (string.IsNullOrWhiteSpace(keyLogJson)) return;

            try
            {
                var entry = System.Text.Json.JsonSerializer.Deserialize<KeyLog>(
                    keyLogJson,
                    new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true });

                if (entry != null)
                {
                    entry.MachineId  = machineId;
                    entry.ReceivedAt = DateTime.UtcNow;
                    if (string.IsNullOrEmpty(entry.Id))
                        entry.Id = Guid.NewGuid().ToString();

                    _keyLogService.Add(entry);

                    // Broadcast real-time to all connected admin clients
                    await Clients.All.SendAsync("OnKeyLog", machineId, entry);
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[Hub] PublishKeyLog error: {ex.Message}");
            }
        }

        // ── File Browser ──────────────────────────────────────────────────

        // Client requests a file download via hub. Using Context.ConnectionId here
        // avoids depending on JS-side connectionId (which can be null with skipNegotiation).
        public async Task RequestFileDownload(string machineId, string requestId, string filePath)
        {
            if (string.IsNullOrWhiteSpace(machineId))
                throw new HubException("machineId is required");
            if (string.IsNullOrWhiteSpace(requestId))
                throw new HubException("requestId is required");
            if (string.IsNullOrWhiteSpace(filePath))
                throw new HubException("filePath is required");

            if (!MachineConnections.TryGetValue(machineId, out var agentConnId))
                throw new HubException("Agent not online");

            await Clients.Client(agentConnId).SendAsync(
                "StartFileDownload",
                machineId,
                requestId,
                Context.ConnectionId,
                filePath
            );
            TryLog(machineId, "DownloadFile", $"File: {filePath}");
        }

        // Agent sends back directory listing; forward to waiting controller + caller client
        public async Task OnDirectoryListed(string machineId, string requestId, string jsonResult)
        {
            OnDirectoryListedEvent?.Invoke(machineId, requestId, jsonResult);
            await Task.CompletedTask;
        }

        // Agent sends one chunk of a file; forward directly to the requesting client
        public async Task OnFileChunk(
            string machineId, string requestId, string targetConnId,
            int chunkIndex, int totalChunks,
            string base64Data, string fileName, long fileSize)
        {
            OnFileChunkEvent?.Invoke(machineId, requestId, targetConnId, chunkIndex, totalChunks, base64Data, fileName, fileSize);

            if (!string.IsNullOrEmpty(targetConnId))
            {
                await Clients.Client(targetConnId).SendAsync(
                    "OnFileChunk", machineId, requestId, chunkIndex, totalChunks, base64Data, fileName, fileSize);
            }
        }

        // Agent signals a download error
        public async Task OnFileChunkError(
            string machineId, string requestId, string targetConnId, string error)
        {
            OnFileChunkErrorEvent?.Invoke(machineId, requestId, targetConnId, error);

            if (!string.IsNullOrEmpty(targetConnId))
            {
                await Clients.Client(targetConnId).SendAsync(
                    "OnFileChunkError", machineId, requestId, error);
            }
        }

        public override async Task OnDisconnectedAsync(Exception exception)
        {
            if (ViewerMachines.TryRemove(Context.ConnectionId, out var machineMap))
            {
                var machineIds = machineMap.Keys.ToList();
                foreach (var subscribedMachineId in machineIds)
                {
                    await RemoveViewerFromMachineAsync(subscribedMachineId, Context.ConnectionId);
                }
            }

            if (ViewerWebcamMachines.TryRemove(Context.ConnectionId, out var webcamMachineMap))
            {
                var machineIds = webcamMachineMap.Keys.ToList();
                foreach (var subscribedMachineId in machineIds)
                {
                    await RemoveWebcamViewerFromMachineAsync(subscribedMachineId, Context.ConnectionId);
                }
            }

            // Remove machine if agent disconnects
            var machineId = "";
            foreach (var kv in MachineConnections)
            {
                if (kv.Value == Context.ConnectionId)
                {
                    machineId = kv.Key;
                    break;
                }
            }
            if (!string.IsNullOrEmpty(machineId))
            {
                MachineConnections.TryRemove(machineId, out _);
                _machineService.SetOnline(machineId, false);
                await Clients.All.SendAsync("OnMachineStatusChanged", machineId, false);
            }
            await base.OnDisconnectedAsync(exception);
        }

        private async Task RemoveViewerFromMachineAsync(string machineId, string viewerConnectionId)
        {
            if (MachineViewers.TryGetValue(machineId, out var viewers))
            {
                viewers.TryRemove(viewerConnectionId, out _);

                if (viewers.IsEmpty)
                {
                    MachineViewers.TryRemove(machineId, out _);

                    if (MachineConnections.TryGetValue(machineId, out var agentConnId))
                    {
                        await Clients.Client(agentConnId).SendAsync("StopLiveView", machineId);
                    }
                }
            }

            if (ViewerMachines.TryGetValue(viewerConnectionId, out var subscribedMachines))
            {
                subscribedMachines.TryRemove(machineId, out _);
                if (subscribedMachines.IsEmpty)
                {
                    ViewerMachines.TryRemove(viewerConnectionId, out _);
                }
            }
        }

        private async Task RemoveWebcamViewerFromMachineAsync(string machineId, string viewerConnectionId)
        {
            if (MachineWebcamViewers.TryGetValue(machineId, out var viewers))
            {
                viewers.TryRemove(viewerConnectionId, out _);

                if (viewers.IsEmpty)
                {
                    MachineWebcamViewers.TryRemove(machineId, out _);

                    if (MachineConnections.TryGetValue(machineId, out var agentConnId))
                    {
                        await Clients.Client(agentConnId).SendAsync("StopWebcamStream", machineId);
                    }
                }
            }

            if (ViewerWebcamMachines.TryGetValue(viewerConnectionId, out var subscribedMachines))
            {
                subscribedMachines.TryRemove(machineId, out _);
                if (subscribedMachines.IsEmpty)
                {
                    ViewerWebcamMachines.TryRemove(viewerConnectionId, out _);
                }
            }
        }
    }
}