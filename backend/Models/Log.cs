using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace RemoteSupport.Models
{
    [Table("LOGS")]
    public class Log
    {
        [Key]
        [Column("log_id")]
        public long LogId { get; set; }

        [Column("user_id")]
        public int UserId { get; set; }

        [Column("agent_id")]
        [MaxLength(100)]
        public string AgentId { get; set; } = string.Empty; // MachineId (string)

        [Column("action_name")]
        [MaxLength(200)]
        public string ActionName { get; set; } = string.Empty;

        [Column("details")]
        public string Details { get; set; } = string.Empty;

        [Column("start")]
        public DateTime Start { get; set; }

        [Column("end")]
        public DateTime End { get; set; }

        // Navigation property
        [ForeignKey("UserId")]
        public User? User { get; set; }
    }
}
