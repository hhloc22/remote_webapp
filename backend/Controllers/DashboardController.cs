using System.Linq;
using Microsoft.AspNetCore.Mvc;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class DashboardController : ControllerBase
    {
        private readonly MachineService _machineService;
        private readonly SessionService _sessionService;

        public DashboardController(MachineService machineService, SessionService sessionService)
        {
            _machineService = machineService;
            _sessionService = sessionService;
        }

        [HttpGet("stats")]
        public ActionResult GetStats()
        {
            var machines = _machineService.GetAll();
            var sessions = _sessionService.GetActive();
            return Ok(new
            {
                totalMachines = machines.Count(),
                onlineMachines = machines.Count(m => m.IsOnline),
                activeSessions = sessions.Count()
            });
        }
    }
}