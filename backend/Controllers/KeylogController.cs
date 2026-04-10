using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using RemoteSupport.Hubs;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/keylogs")]
    public class KeylogController : ControllerBase
    {
        private readonly KeyLogService _keyLogService;
        private readonly IHubContext<RemoteHub> _hubContext;

        public KeylogController(KeyLogService keyLogService, IHubContext<RemoteHub> hubContext)
        {
            _keyLogService = keyLogService;
            _hubContext    = hubContext;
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

            await _hubContext.Clients.Client(agentConnId).SendAsync("StartKeylogger", machineId);
            return Ok();
        }

        // POST api/keylogs/{machineId}/stop
        [HttpPost("{machineId}/stop")]
        public async Task<IActionResult> Stop(string machineId)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            await _hubContext.Clients.Client(agentConnId).SendAsync("StopKeylogger", machineId);
            return Ok();
        }
    }
}
