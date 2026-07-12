using Microsoft.EntityFrameworkCore;
using RemoteSupport.Models;

namespace RemoteSupport.Data
{
    public class AppDbContext : DbContext
    {
        public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

        public DbSet<Machine> Agents { get; set; }
        public DbSet<User> Users { get; set; }
        public DbSet<Log> Logs { get; set; }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            // Map Machine model -> AGENTS table
            modelBuilder.Entity<Machine>(entity =>
            {
                entity.ToTable("AGENTS");

                entity.HasKey(m => m.Id);
                entity.Property(m => m.Id)
                      .HasColumnName("agent_id")
                      .IsRequired();

                entity.Property(m => m.Name)
                      .HasColumnName("hostname")
                      .IsRequired();

                entity.Property(m => m.IpAddress)
                      .HasColumnName("ip_address");

                entity.Property(m => m.LastSeen)
                      .HasColumnName("last_seen");

                // Convert bool IsOnline <-> "online"/"offline" string in DB
                entity.Property(m => m.IsOnline)
                      .HasColumnName("status")
                      .HasConversion(
                          v => v ? "online" : "offline",
                          v => v == "online"
                      );
            });

            // USERS unique constraint on username
            modelBuilder.Entity<User>(entity =>
            {
                entity.HasIndex(u => u.Username).IsUnique();
            });

            // LOGS foreign key to USERS
            modelBuilder.Entity<Log>(entity =>
            {
                entity.HasOne(l => l.User)
                      .WithMany()
                      .HasForeignKey(l => l.UserId)
                      .OnDelete(DeleteBehavior.Restrict);
            });
        }
    }
}
