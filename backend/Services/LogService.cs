using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.EntityFrameworkCore;
using RemoteSupport.Data;
using RemoteSupport.Models;

namespace RemoteSupport.Services
{
    public class LogService
    {
        private readonly IDbContextFactory<AppDbContext> _dbFactory;

        public LogService(IDbContextFactory<AppDbContext> dbFactory)
        {
            _dbFactory = dbFactory;
        }

        public void Add(Log log)
        {
            using var db = _dbFactory.CreateDbContext();
            db.Logs.Add(log);
            db.SaveChanges();
        }

        public IEnumerable<Log> GetAll()
        {
            using var db = _dbFactory.CreateDbContext();
            return db.Logs
                     .Include(l => l.User)
                     .OrderByDescending(l => l.Start)
                     .ToList();
        }

        public IEnumerable<Log> GetByAgent(string agentId)
        {
            using var db = _dbFactory.CreateDbContext();
            return db.Logs
                     .Where(l => l.AgentId == agentId)
                     .Include(l => l.User)
                     .OrderByDescending(l => l.Start)
                     .ToList();
        }

        public IEnumerable<Log> GetByUser(int userId)
        {
            using var db = _dbFactory.CreateDbContext();
            return db.Logs
                     .Where(l => l.UserId == userId)
                     .OrderByDescending(l => l.Start)
                     .ToList();
        }
    }
}
