using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Builder;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.IdentityModel.Tokens;
using RemoteSupport.Data;
using RemoteSupport.Hubs;
using RemoteSupport.Repositories;
using RemoteSupport.Services;

var builder = WebApplication.CreateBuilder(args);

// --- SQLite + EF Core ---
builder.Services.AddDbContextFactory<AppDbContext>(options =>
    options.UseSqlite(builder.Configuration.GetConnectionString("DefaultConnection")));

// --- JWT Authentication ---
var jwtSection = builder.Configuration.GetSection("Jwt");
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer           = true,
            ValidateAudience         = true,
            ValidateLifetime         = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer              = jwtSection["Issuer"],
            ValidAudience            = jwtSection["Audience"],
            IssuerSigningKey         = new SymmetricSecurityKey(
                                           Encoding.UTF8.GetBytes(jwtSection["Key"]!))
        };

        // Allow JWT in SignalR query string
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = ctx =>
            {
                var accessToken = ctx.Request.Query["access_token"];
                var path = ctx.HttpContext.Request.Path;
                if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/remotehub"))
                    ctx.Token = accessToken;
                return System.Threading.Tasks.Task.CompletedTask;
            }
        };
    });

builder.Services.AddAuthorization();

// --- Controllers & SignalR ---
builder.Services.AddControllers();
builder.Services.AddSignalR(options =>
{
    options.MaximumReceiveMessageSize = 64 * 1024 * 1024;
    options.EnableDetailedErrors = true;
});

// --- Application Services ---
builder.Services.AddSingleton<MachineRepository>();
builder.Services.AddSingleton<SessionRepository>();
builder.Services.AddSingleton<MachineService>();
builder.Services.AddSingleton<SessionService>();
builder.Services.AddSingleton<RemoteSupport.Repositories.KeyLogRepository>();
builder.Services.AddSingleton<RemoteSupport.Services.KeyLogService>();
builder.Services.AddSingleton<AuthService>();
builder.Services.AddSingleton<LogService>();
builder.Services.AddHostedService<RemoteSupport.Services.HeartbeatMonitorService>();

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy.AllowAnyHeader().AllowAnyMethod().AllowAnyOrigin();
    });
});

var app = builder.Build();

// --- Init DB & seed ---
using (var scope = app.Services.CreateScope())
{
    var dbFactory = scope.ServiceProvider.GetRequiredService<IDbContextFactory<AppDbContext>>();
    using var db = dbFactory.CreateDbContext();
    db.Database.EnsureCreated();

    var authService = scope.ServiceProvider.GetRequiredService<AuthService>();
    authService.SeedAdminIfEmpty();
}

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapHub<RemoteHub>("/remotehub");

app.Run("http://0.0.0.0:5000");