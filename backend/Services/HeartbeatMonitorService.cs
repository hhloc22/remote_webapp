using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Hosting;
using RemoteSupport.Hubs;

namespace RemoteSupport.Services
{
    /// <summary>
    /// Background service that detects agents which stopped sending heartbeats
    /// (e.g. process froze without closing the TCP connection) and marks them offline.
    /// </summary>
    public class HeartbeatMonitorService : BackgroundService
    {
        // Agent sends every 5 s — mark offline after 3 missed beats (15 s + 5 s buffer = 20 s)
        private static readonly TimeSpan CheckInterval = TimeSpan.FromSeconds(10);
        private static readonly TimeSpan HeartbeatTimeout = TimeSpan.FromSeconds(20);

        private readonly MachineService _machineService;
        private readonly IHubContext<RemoteHub> _hubContext;

        public HeartbeatMonitorService(MachineService machineService, IHubContext<RemoteHub> hubContext)
        {
            _machineService = machineService;
            _hubContext = hubContext;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    await Task.Delay(CheckInterval, stoppingToken);
                    await CheckStaleMachinesAsync();
                }
                catch (TaskCanceledException)
                {
                    break;
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[HeartbeatMonitor] Error: {ex.Message}");
                }
            }
        }

        private async Task CheckStaleMachinesAsync()
        {
            var now = DateTime.UtcNow;
            var staleMachines = _machineService.GetAll()
                .Where(m => m.IsOnline && (now - m.LastSeen) > HeartbeatTimeout)
                .ToList();

            foreach (var machine in staleMachines)
            {
                Console.WriteLine(
                    $"[HeartbeatMonitor] Machine '{machine.Name}' ({machine.Id}) " +
                    $"last seen {(now - machine.LastSeen).TotalSeconds:F0}s ago — marking offline.");

                // Remove stale SignalR connection entry
                RemoteHub.MachineConnections.TryRemove(machine.Id, out _);

                // Persist offline state
                _machineService.SetOnline(machine.Id, false);

                // Notify all frontend clients in real-time
                await _hubContext.Clients.All.SendAsync("OnMachineStatusChanged", machine.Id, false);
            }
        }
    }
}
