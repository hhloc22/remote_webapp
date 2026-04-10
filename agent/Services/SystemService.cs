using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Microsoft.VisualBasic.Devices;

namespace Agent.Services;

public class SystemService
{
    [StructLayout(LayoutKind.Sequential)]
    private struct FileTime
    {
        public uint DwLowDateTime;
        public uint DwHighDateTime;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetSystemTimes(out FileTime idleTime, out FileTime kernelTime, out FileTime userTime);

    public async Task<object> GetSystemInfoAsync(string ipAddress)
    {
        var bootTime = DateTime.UtcNow - TimeSpan.FromMilliseconds(Environment.TickCount64);
        var uptime = DateTime.UtcNow - bootTime;

        var cpu = Environment.GetEnvironmentVariable("PROCESSOR_IDENTIFIER") ?? "Unknown CPU";
        var cpuUsage = await GetCpuUsagePercentAsync();

        ulong totalRam = 0;
        ulong availableRam = 0;
        try
        {
            var computerInfo = new ComputerInfo();
            totalRam = computerInfo.TotalPhysicalMemory;
            availableRam = computerInfo.AvailablePhysicalMemory;
        }
        catch
        {
            totalRam = 0;
            availableRam = 0;
        }

        var usedRam = totalRam > availableRam ? totalRam - availableRam : 0;
        var ramUsage = totalRam > 0 ? (int)Math.Round(usedRam * 100d / totalRam) : 0;
        var ramText = totalRam > 0
            ? $"{ToGb(usedRam):0.0} GB / {ToGb(totalRam):0.0} GB"
            : "N/A";

        var systemRoot = Path.GetPathRoot(Environment.SystemDirectory) ?? @"C:\";
        var diskText = "N/A";
        var diskUsage = 0;
        try
        {
            var drive = new DriveInfo(systemRoot);
            if (drive.IsReady)
            {
                var used = drive.TotalSize - drive.AvailableFreeSpace;
                diskUsage = drive.TotalSize > 0 ? (int)Math.Round(used * 100d / drive.TotalSize) : 0;
                diskText = $"{ToGb((ulong)used):0.0} GB / {ToGb((ulong)drive.TotalSize):0.0} GB ({drive.Name})";
            }
        }
        catch
        {
            diskText = "N/A";
            diskUsage = 0;
        }

        return new
        {
            os = RuntimeInformation.OSDescription,
            hostname = Environment.MachineName,
            uptime = FormatUptime(uptime),
            cpu,
            cpuUsage,
            ram = ramText,
            ramUsage,
            disk = diskText,
            diskUsage,
            ip = ipAddress,
            lastBoot = bootTime.ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss"),
        };
    }

    public Task<object> ShutdownAsync()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            ExecuteCommand("shutdown", "/s /t 0");
        else
            ExecuteCommand("shutdown", "-h now");
        return Task.FromResult<object>(new { status = "shutdown" });
    }

    public Task<object> RestartAsync()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            ExecuteCommand("shutdown", "/r /t 0");
        else
            ExecuteCommand("reboot", "");
        return Task.FromResult<object>(new { status = "restart" });
    }

    public Task<object> LockAsync()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            ExecuteCommand("rundll32.exe", "user32.dll,LockWorkStation");
        return Task.FromResult<object>(new { status = "locked" });
    }

    public Task<object> GetProcessListAsync()
    {
        var procs = Process.GetProcesses()
            .Select(p => new { p.Id, p.ProcessName, p.WorkingSet64 })
            .ToList();
        return Task.FromResult<object>(procs);
    }

    public Task<object> KillProcessAsync(string payload)
    {
        if (int.TryParse(payload, out int pid))
        {
            try
            {
                var proc = Process.GetProcessById(pid);
                proc.Kill();
                return Task.FromResult<object>(new { status = "killed", pid });
            }
            catch (Exception ex)
            {
                return Task.FromResult<object>(new { error = ex.Message });
            }
        }
        return Task.FromResult<object>(new { error = "Invalid PID" });
    }

    private static void ExecuteCommand(string fileName, string arguments)
    {
        var psi = new ProcessStartInfo
        {
            FileName = fileName,
            Arguments = arguments,
            CreateNoWindow = true,
            UseShellExecute = false,
        };
        Process.Start(psi);
    }

    private static async Task<int> GetCpuUsagePercentAsync()
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            return 0;

        try
        {
            if (!GetSystemTimes(out var idle1, out var kernel1, out var user1))
                return 0;

            await Task.Delay(200);

            if (!GetSystemTimes(out var idle2, out var kernel2, out var user2))
                return 0;

            var idle = SubtractFileTime(idle2, idle1);
            var kernel = SubtractFileTime(kernel2, kernel1);
            var user = SubtractFileTime(user2, user1);
            var total = kernel + user;

            if (total <= 0)
                return 0;

            var usage = (int)Math.Round((1.0 - (double)idle / total) * 100);
            return Math.Clamp(usage, 0, 100);
        }
        catch
        {
            return 0;
        }
    }

    private static ulong SubtractFileTime(FileTime a, FileTime b)
    {
        var aVal = ((ulong)a.DwHighDateTime << 32) | a.DwLowDateTime;
        var bVal = ((ulong)b.DwHighDateTime << 32) | b.DwLowDateTime;
        return aVal >= bVal ? aVal - bVal : 0;
    }

    private static double ToGb(ulong bytes) => bytes / 1024d / 1024d / 1024d;

    private static string FormatUptime(TimeSpan ts)
    {
        return $"{(int)ts.TotalDays}d {ts.Hours}h {ts.Minutes}m";
    }
}