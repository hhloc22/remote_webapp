using System;
using System.Collections.Generic;
using Microsoft.AspNetCore.Mvc;
using RemoteSupport.Models;
using RemoteSupport.Services;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class MachinesController : ControllerBase
    {
        private readonly MachineService _service;

        public MachinesController(MachineService service) => _service = service;

        [HttpGet]
        public ActionResult<IEnumerable<Machine>> Get() => Ok(_service.GetAll());

        [HttpPost]
        public ActionResult Add([FromBody] Machine machine)
        {
            if (string.IsNullOrWhiteSpace(machine.Id))
                machine.Id = Guid.NewGuid().ToString();
            machine.LastSeen = DateTime.UtcNow;
            _service.Add(machine);
            return Ok(machine);
        }

        [HttpDelete("{id}")]
        public ActionResult Delete(string id)
        {
            _service.Remove(id);
            return NoContent();
        }

        [HttpGet("search")]
        public ActionResult<IEnumerable<Machine>> Search([FromQuery] string keyword)
        {
            return Ok(_service.Search(keyword ?? ""));
        }
    }
}