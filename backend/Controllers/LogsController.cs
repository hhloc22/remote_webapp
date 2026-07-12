using System;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RemoteSupport.Models;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/logs")]
    [Authorize]
    public class LogsController : ControllerBase
    {
        private readonly LogService _logService;

        public LogsController(LogService logService)
        {
            _logService = logService;
        }

        /// <summary>GET /api/logs — Lấy tất cả log hành động.</summary>
        [HttpGet]
        public IActionResult GetAll([FromQuery] string? agentId, [FromQuery] int? userId)
        {
            if (!string.IsNullOrWhiteSpace(agentId))
                return Ok(_logService.GetByAgent(agentId));
            if (userId.HasValue)
                return Ok(_logService.GetByUser(userId.Value));
            return Ok(_logService.GetAll());
        }

        /// <summary>POST /api/logs — Ghi log thủ công (dùng nội bộ hoặc test).</summary>
        [HttpPost]
        public IActionResult Add([FromBody] Log log)
        {
            log.Start = log.Start == default ? DateTime.UtcNow : log.Start;
            log.End   = log.End   == default ? DateTime.UtcNow : log.End;
            _logService.Add(log);
            return CreatedAtAction(nameof(GetAll), new { }, log);
        }
    }
}
