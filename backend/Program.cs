using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using RemoteSupport.Hubs;
using RemoteSupport.Repositories;
using RemoteSupport.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers();
builder.Services.AddSignalR(options =>
{
    options.MaximumReceiveMessageSize = 64 * 1024 * 1024; // 64 MB to handle chunked file transfers
    options.EnableDetailedErrors = true;
});
builder.Services.AddSingleton<MachineRepository>();
builder.Services.AddSingleton<SessionRepository>();
builder.Services.AddSingleton<MachineService>();
builder.Services.AddSingleton<SessionService>();
builder.Services.AddSingleton<RemoteSupport.Repositories.KeyLogRepository>();
builder.Services.AddSingleton<RemoteSupport.Services.KeyLogService>();
builder.Services.AddHostedService<RemoteSupport.Services.HeartbeatMonitorService>();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy.AllowAnyHeader().AllowAnyMethod().AllowAnyOrigin();
    });
});

var app = builder.Build();

app.UseCors();
app.MapControllers();
app.MapHub<RemoteHub>("/remotehub");

app.Run("http://0.0.0.0:5000");