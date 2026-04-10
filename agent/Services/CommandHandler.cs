// Enable nullable reference types to avoid CS8632 warning
#nullable enable
using System;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR.Client;
using System.Text.Json;

namespace Agent.Services;

public class CommandHandler
{
    private readonly Guid _deviceId;
    private readonly HubConnection _connection;
    private readonly SystemService _systemService = new();
    private readonly FileService _fileService = new();
    private readonly ScreenService _screenService = new();

    public CommandHandler(Guid deviceId, HubConnection connection)
    {
        _deviceId = deviceId;
        _connection = connection;
    }

    public async Task HandleCommandAsync(string commandJson)
    {
        try
        {
            var cmd = JsonSerializer.Deserialize<RemoteCommand>(commandJson);
            if (cmd == null) return;

            object? result = cmd.Type switch
            {
                "shutdown" => await _systemService.ShutdownAsync(),
                "restart" => await _systemService.RestartAsync(),
                "lock" => await _systemService.LockAsync(),
                "process_list" => await _systemService.GetProcessListAsync(),
                "process_kill" => await _systemService.KillProcessAsync(cmd.Payload),
                "file_list" => await _fileService.ListFilesAsync(cmd.Payload),
                "file_download" => await _fileService.DownloadFileAsync(cmd.Payload),
                "file_upload" => await _fileService.UploadFileAsync(cmd.Payload),
                "file_delete" => await _fileService.DeleteFileAsync(cmd.Payload),
                "screen_capture" => await _screenService.CaptureScreenAsync(),
                _ => new { error = "Unknown command" }
            };

            var response = JsonSerializer.Serialize(new
            {
                commandId = cmd.Id,
                deviceId = _deviceId,
                type = cmd.Type,
                result
            });

            await _connection.InvokeAsync("ReceiveResponseFromDevice", _deviceId, response);
        }
        catch (Exception ex)
        {
            var error = JsonSerializer.Serialize(new
            {
                deviceId = _deviceId,
                error = ex.Message
            });
            await _connection.InvokeAsync("ReceiveResponseFromDevice", _deviceId, error);
        }
    }

    private class RemoteCommand
    {
        public Guid Id { get; set; }
        public Guid DeviceId { get; set; }
        public string Type { get; set; } = "";
        public string Payload { get; set; } = "";
    }
}