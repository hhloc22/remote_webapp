using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using RemoteSupport.Hubs;
using RemoteSupport.Models;
using RemoteSupport.Services;
using System;
using System.Collections.Concurrent;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using System.Collections.Generic;

namespace RemoteSupport.Controllers
{
    [ApiController]
    [Route("api/agent")]
    [Authorize]
    public class AgentController : ControllerBase
    {
        private readonly IHubContext<RemoteHub> _hubContext;
        private readonly LogService _logService;

        public AgentController(IHubContext<RemoteHub> hubContext, LogService logService)
        {
            _hubContext = hubContext;
            _logService = logService;
        }

        private void WriteLog(string agentId, string actionName, string details, DateTime start)
        {
            if (!int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var uid)) return;
            _logService.Add(new Log { UserId = uid, AgentId = agentId, ActionName = actionName, Details = details, Start = start, End = DateTime.UtcNow });
        }

        public sealed class StartProcessRequest
        {
            public string FilePath { get; set; } = string.Empty;
        }

        public sealed class StartApplicationRequest
        {
            public string ExecutablePath { get; set; } = string.Empty;
        }

        public sealed class SystemCommandResult
        {
            public bool Success { get; set; }
            public string Command { get; set; } = string.Empty;
            public string Message { get; set; } = string.Empty;
        }

        [HttpGet("{machineId}/system-info")]
        public async Task<IActionResult> GetSystemInfo(string machineId)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var requestId = Guid.NewGuid().ToString();
            var tcs = new TaskCompletionSource<object>(TaskCreationOptions.RunContinuationsAsynchronously);

            void Handler(string mid, string reqId, object info)
            {
                if (mid == machineId && reqId == requestId)
                    tcs.TrySetResult(info);
            }

            RemoteHub.OnSystemInfoReceived += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId)
                    .SendAsync("GetSystemInfo", machineId, requestId);

                var completed = await Task.WhenAny(tcs.Task, Task.Delay(7000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");

                return Ok(await tcs.Task);
            }
            finally
            {
                RemoteHub.OnSystemInfoReceived -= Handler;
            }
        }

        [HttpPost("{machineId}/system/restart")]
        [Authorize(Roles = "admin")]
        public async Task<IActionResult> RestartMachine(string machineId)
        {
            var start = DateTime.UtcNow;
            var result = await ExecuteSystemCommand(machineId, "RestartMachine", "restart", timeoutMs: 40_000);
            if (result is OkObjectResult) WriteLog(machineId, "Restart", "System restart requested", start);
            return result;
        }

        [HttpPost("{machineId}/system/shutdown")]
        [Authorize(Roles = "admin")]
        public async Task<IActionResult> ShutdownMachine(string machineId)
        {
            var start = DateTime.UtcNow;
            var result = await ExecuteSystemCommand(machineId, "ShutdownMachine", "shutdown", timeoutMs: 40_000);
            if (result is OkObjectResult) WriteLog(machineId, "Shutdown", "System shutdown requested", start);
            return result;
        }

        // GET: api/agent/{machineId}/processes
        [HttpGet("{machineId}/processes")]
        public async Task<IActionResult> GetProcesses(string machineId)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var tcs = new TaskCompletionSource<object>();
            var requestId = Guid.NewGuid().ToString();

            void Handler(string respRequestId, string replyToConnId, object processes)
            {
                if (respRequestId == requestId && replyToConnId == agentConnId)
                {
                    tcs.TrySetResult(processes);
                }
            }

            // Đăng ký handler tạm thời
            RemoteHub.OnProcessesListed += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId).SendAsync("ListProcesses", requestId, agentConnId);
                var completed = await Task.WhenAny(tcs.Task, Task.Delay(5000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");
                var result = tcs.Task.Result;
                return Ok(result);
            }
            finally
            {
                RemoteHub.OnProcessesListed -= Handler;
            }
        }

        [HttpGet("{machineId}/applications")]
        public async Task<IActionResult> GetApplications(string machineId)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var tcs = new TaskCompletionSource<object>();
            var requestId = Guid.NewGuid().ToString();

            void Handler(string respRequestId, string replyToConnId, object applications)
            {
                if (respRequestId == requestId && replyToConnId == agentConnId)
                {
                    tcs.TrySetResult(applications);
                }
            }

            RemoteHub.OnApplicationsListed += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId).SendAsync("ListApplications", requestId, agentConnId);
                var completed = await Task.WhenAny(tcs.Task, Task.Delay(5000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");
                return Ok(await tcs.Task);
            }
            finally
            {
                RemoteHub.OnApplicationsListed -= Handler;
            }
        }

        [HttpPost("{machineId}/processes/start")]
        public async Task<IActionResult> StartProcess(string machineId, [FromBody] StartProcessRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.FilePath))
                return BadRequest("File path is required");
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var start = DateTime.UtcNow;
            var tcs = new TaskCompletionSource<(bool success, int pid, string error)>();
            var requestId = Guid.NewGuid().ToString();

            void Handler(string respRequestId, string replyToConnId, bool success, int pid, string error)
            {
                if (respRequestId == requestId && replyToConnId == agentConnId)
                    tcs.TrySetResult((success, pid, error));
            }

            RemoteHub.OnProcessStarted += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId).SendAsync("StartProcess", requestId, agentConnId, request.FilePath);
                var completed = await Task.WhenAny(tcs.Task, Task.Delay(5000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");

                var result = await tcs.Task;
                if (!result.success)
                    return BadRequest(new { message = result.error });

                WriteLog(machineId, "StartProcess", $"File: {request.FilePath}", start);
                return Ok(new { message = "Khởi động thành công", pid = result.pid });
            }
            finally
            {
                RemoteHub.OnProcessStarted -= Handler;
            }
        }

        [HttpPost("{machineId}/processes/{pid}/stop")]
        public async Task<IActionResult> StopProcess(string machineId, int pid)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var start = DateTime.UtcNow;
            var tcs = new TaskCompletionSource<(bool success, int stoppedPid, string error)>();
            var requestId = Guid.NewGuid().ToString();

            void Handler(string respRequestId, string replyToConnId, bool success, int stoppedPid, string error)
            {
                if (respRequestId == requestId && replyToConnId == agentConnId)
                    tcs.TrySetResult((success, stoppedPid, error));
            }

            RemoteHub.OnProcessStopped += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId).SendAsync("StopProcess", requestId, agentConnId, pid);
                var completed = await Task.WhenAny(tcs.Task, Task.Delay(5000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");

                var result = await tcs.Task;
                if (!result.success)
                    return BadRequest(new { message = result.error });

                WriteLog(machineId, "StopProcess", $"PID: {result.stoppedPid}", start);
                return Ok(new { message = "Xóa thành công tiến trình có PID", pid = result.stoppedPid });
            }
            finally
            {
                RemoteHub.OnProcessStopped -= Handler;
            }
        }

        [HttpPost("{machineId}/applications/start")]
        public async Task<IActionResult> StartApplication(string machineId, [FromBody] StartApplicationRequest request)
        {
            if (string.IsNullOrWhiteSpace(request.ExecutablePath))
                return BadRequest(new { message = "Executable path is required" });
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var start = DateTime.UtcNow;
            var tcs = new TaskCompletionSource<(bool success, int pid, string error)>();
            var requestId = Guid.NewGuid().ToString();

            void Handler(string respRequestId, string replyToConnId, bool success, int pid, string error)
            {
                if (respRequestId == requestId && replyToConnId == agentConnId)
                    tcs.TrySetResult((success, pid, error));
            }

            RemoteHub.OnApplicationStarted += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId).SendAsync("StartApplication", requestId, agentConnId, request.ExecutablePath);
                var completed = await Task.WhenAny(tcs.Task, Task.Delay(5000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");

                var result = await tcs.Task;
                if (!result.success)
                    return BadRequest(new { message = result.error });

                WriteLog(machineId, "StartApplication", $"Exe: {request.ExecutablePath}", start);
                return Ok(new { message = "Khởi động thành công", pid = result.pid });
            }
            finally
            {
                RemoteHub.OnApplicationStarted -= Handler;
            }
        }

        [HttpPost("{machineId}/applications/{pid}/stop")]
        public async Task<IActionResult> StopApplication(string machineId, int pid)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var start = DateTime.UtcNow;
            var tcs = new TaskCompletionSource<(bool success, int stoppedPid, string error)>();
            var requestId = Guid.NewGuid().ToString();

            void Handler(string respRequestId, string replyToConnId, bool success, int stoppedPid, string error)
            {
                if (respRequestId == requestId && replyToConnId == agentConnId)
                    tcs.TrySetResult((success, stoppedPid, error));
            }

            RemoteHub.OnApplicationStopped += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId).SendAsync("StopApplication", requestId, agentConnId, pid);
                var completed = await Task.WhenAny(tcs.Task, Task.Delay(5000));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");

                var result = await tcs.Task;
                if (!result.success)
                    return BadRequest(new { message = result.error });

                WriteLog(machineId, "StopApplication", $"PID: {result.stoppedPid}", start);
                return Ok(new { message = "Đóng thành công ứng dụng có PID", pid = result.stoppedPid });
            }
            finally
            {
                RemoteHub.OnApplicationStopped -= Handler;
            }
        }

        private async Task<IActionResult> ExecuteSystemCommand(string machineId, string hubMethod, string expectedCommand, int timeoutMs = 7_000)
        {
            if (!RemoteHub.MachineConnections.TryGetValue(machineId, out var agentConnId))
                return NotFound("Agent not online");

            var requestId = Guid.NewGuid().ToString();
            var tcs = new TaskCompletionSource<SystemCommandResult>(TaskCreationOptions.RunContinuationsAsynchronously);

            void Handler(string mid, string reqId, string command, bool success, string message)
            {
                if (mid == machineId && reqId == requestId && string.Equals(command, expectedCommand, StringComparison.OrdinalIgnoreCase))
                {
                    tcs.TrySetResult(new SystemCommandResult
                    {
                        Success = success,
                        Command = command,
                        Message = message,
                    });
                }
            }

            RemoteHub.OnSystemCommandResultReceived += Handler;
            try
            {
                await _hubContext.Clients.Client(agentConnId)
                    .SendAsync(hubMethod, machineId, requestId);

                var completed = await Task.WhenAny(tcs.Task, Task.Delay(timeoutMs));
                if (completed != tcs.Task)
                    return StatusCode(504, "Timeout waiting for agent");

                var result = await tcs.Task;
                if (!result.Success)
                    return BadRequest(new { message = result.Message, command = result.Command });

                return Ok(new { message = result.Message, command = result.Command });
            }
            finally
            {
                RemoteHub.OnSystemCommandResultReceived -= Handler;
            }
        }
    }
}
