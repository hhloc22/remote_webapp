using System;
using System.Threading.Tasks;
using System.Net;
using System.Runtime.InteropServices;
using System.IO;
using System.Linq;

namespace Agent.Services;

public static class DeviceInfoService
{
    private const string DeviceIdFile = "deviceid.txt";

    public static Guid LoadOrCreateDeviceId()
    {
        if (File.Exists(DeviceIdFile))
        {
            var txt = File.ReadAllText(DeviceIdFile);
            if (Guid.TryParse(txt, out var id)) return id;
        }
        var newId = Guid.NewGuid();
        File.WriteAllText(DeviceIdFile, newId.ToString());
        return newId;
    }

    public static object CollectDeviceInfo(Guid deviceId)
    {
        return new
        {
            Id = deviceId,
            Name = Environment.MachineName,
            IP = GetLocalIp(),
            OS = RuntimeInformation.OSDescription,
            LastSeen = DateTime.UtcNow,
            Status = "Online"
        };
    }

    public static string GetLocalIp()
    {
        string localIP = "127.0.0.1";
        foreach (var ip in Dns.GetHostEntry(Dns.GetHostName()).AddressList)
        {
            if (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork)
            {
                localIP = ip.ToString();
                break;
            }
        }
        return localIP;
    }
}