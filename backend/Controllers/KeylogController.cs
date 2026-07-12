using System;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using RemoteSupport.Hubs;
using RemoteSupport.Models;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/keylogs")]
    [Authorize]
    public class KeylogController : ControllerBase
    {
        private readonly KeyLogService _keyLogService;
        private readonly IHubContext<RemoteHub> _hubContext;
        private readonly LogService _logService;

        public KeylogController(KeyLogService keyLogService, IHubContext<RemoteHub> hubContext, LogService logService)
        {
            _keyLogService = keyLogService;
            _hubContext    = hubContext;
            _logService    = logService;
        }

        private void WriteLog(string agentId, string actionName, string details, DateTime start)
        {
            if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var uid)) return;
            _logService.Add(new Log { UserId = uid, AgentId = agentId, ActionName = actionName, Details = details, Start = start, End = DateTime.UtcNow });
        }

        // GET api/keylogs?machineId=xxx
        [HttpGet]
        public IActionResult GetLogs([FromQuery] string? machineId)
        {
            var logs = string.IsNullOrWhiteSpace(machineId)
                ? _keyLogService.GetAll()
                : _keyLogService.GetByMachine(machineId);

            return Ok(logs);
        }

        // POST api/keylogs/{machineId}/start  — tell agent to start keylogger
        [HttpPost("{machineId}/start")]
        public async Task<IActionResult> Start(string machineId)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var start = DateTime.UtcNow;
            await _hubContext.Clients.Client(agentConnId).SendAsync("StartKeylogger", machineId);
            WriteLog(machineId, "StartKeylogger", "Keylogger started", start);
            return Ok();
        }

        // POST api/keylogs/{machineId}/stop
        [HttpPost("{machineId}/stop")]
        public async Task<IActionResult> Stop(string machineId)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var start = DateTime.UtcNow;
            await _hubContext.Clients.Client(agentConnId).SendAsync("StopKeylogger", machineId);
            WriteLog(machineId, "StopKeylogger", "Keylogger stopped", start);
            return Ok();
        }
    }
}
