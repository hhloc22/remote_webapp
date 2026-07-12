using System;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using RemoteSupport.Hubs;
using RemoteSupport.Models;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/files")]
    [Authorize]
    public class FileController : ControllerBase
    {
        private readonly IHubContext<RemoteHub> _hub;
        private readonly LogService _logService;

        public FileController(IHubContext<RemoteHub> hub, LogService logService)
        {
            _hub        = hub;
            _logService = logService;
        }

        private void WriteLog(string agentId, string actionName, string details, DateTime start)
        {
            if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var uid)) return;
            _logService.Add(new Log { UserId = uid, AgentId = agentId, ActionName = actionName, Details = details, Start = start, End = DateTime.UtcNow });
        }

        // ── Browse directory ───────────────────────────────────────────────
        // GET api/files/{machineId}/browse?path=C:\Users
        [HttpGet("{machineId}/browse")]
        public async Task<IActionResult> Browse(string machineId, [FromQuery] string? path)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var browseDirectory = string.IsNullOrWhiteSpace(path) ? "" : path;
            var requestId = Guid.NewGuid().ToString();
            var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);

            void Handler(string mid, string reqId, string json)
            {
                if (reqId == requestId)
                    tcs.TrySetResult(json);
            }

            RemoteHub.OnDirectoryListedEvent += Handler;
            try
            {
                await _hub.Clients.Client(agentConnId)
                    .SendAsync("BrowseDirectory", machineId, requestId, browseDirectory);

                var completed = await Task.WhenAny(tcs.Task, Task.Delay(10_000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");

                var json = await tcs.Task;

                // Return raw JSON as-is (already serialised by agent)
                return Content(json, "application/json");
            }
            finally
            {
                RemoteHub.OnDirectoryListedEvent -= Handler;
            }
        }

        // ── Start chunked download ─────────────────────────────────────────
        // POST api/files/{machineId}/download
        // Body: { "filePath": "C:\\path\\to\\file.txt", "clientConnId": "<hub connId>" }
        [HttpPost("{machineId}/download")]
        public async Task<IActionResult> StartDownload(
            string machineId,
            [FromBody] DownloadRequest req)
        {
            if (string.IsNullOrWhiteSpace(req.FilePath))
                return BadRequest("filePath is required");
            if (string.IsNullOrWhiteSpace(req.ClientConnId))
                return BadRequest("clientConnId is required");

            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var requestId = Guid.NewGuid().ToString();

            await _hub.Clients.Client(agentConnId)
                .SendAsync("StartFileDownload", machineId, requestId, req.ClientConnId, req.FilePath);

            return Ok(new { requestId });
        }

        public sealed class DownloadRequest
        {
            public string FilePath     { get; set; } = string.Empty;
            public string ClientConnId { get; set; } = string.Empty;
        }
    }
}
