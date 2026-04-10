using System;
using System.Collections.Generic;
using Microsoft.AspNetCore.Mvc;
using RemoteSupport.Models;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class SessionsController : ControllerBase
    {
        private readonly SessionService _sessionService;

        public SessionsController(SessionService sessionService)
        {
            _sessionService = sessionService;
        }

        [HttpGet]
        public ActionResult<IEnumerable<Session>> Get() => Ok(_sessionService.GetAll());

        [HttpPost("connect/{machineId}")]
        public ActionResult Connect(string machineId)
        {
            var session = new Session
            {
                Id = Guid.NewGuid().ToString(),
                MachineId = machineId,
                CreatedAt = DateTime.UtcNow,
                IsActive = true
            };
            _sessionService.Add(session);
            return Ok(session);
        }

        [HttpDelete("{id}")]
        public ActionResult Delete(string id)
        {
            _sessionService.Remove(id);
            return NoContent();
        }
    }
}