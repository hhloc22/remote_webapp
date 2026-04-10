using System;

namespace RemoteSupport.Models
{
    public class Session
    {
        public string Id { get; set; }
        public string MachineId { get; set; }
        public string ClientConnectionId { get; set; }
        public string AgentConnectionId { get; set; }
        public DateTime CreatedAt { get; set; }
        public bool IsActive { get; set; }
    }
}