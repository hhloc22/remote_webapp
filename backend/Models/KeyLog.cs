using System;

namespace RemoteSupport.Models
{
    public class KeyLog
    {
        public string Id           { get; set; } = Guid.NewGuid().ToString();
        public string MachineId    { get; set; } = string.Empty;
        public string Window       { get; set; } = string.Empty;
        public string Content      { get; set; } = string.Empty;
        public string Timestamp    { get; set; } = string.Empty;
        public string EndTimestamp { get; set; } = string.Empty;
        public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
    }
}
