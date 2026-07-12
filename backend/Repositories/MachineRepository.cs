using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using Microsoft.EntityFrameworkCore;
using RemoteSupport.Data;
using RemoteSupport.Models;

namespace RemoteSupport.Repositories
{
    public class MachineRepository
    {
        // In-memory cache for fast real-time SignalR access
        private readonly ConcurrentDictionary<string, Machine> _cache = new();
        private readonly IDbContextFactory<AppDbContext> _dbFactory;
        private bool _loaded = false;
        private readonly object _loadLock = new();

        public MachineRepository(IDbContextFactory<AppDbContext> dbFactory)
        {
            _dbFactory = dbFactory;
        }

        // Load all persisted agents from DB into cache on first access
        private void EnsureLoaded()
        {
            if (_loaded) return;
            lock (_loadLock)
            {
                if (_loaded) return;
                using var db = _dbFactory.CreateDbContext();
                foreach (var agent in db.Agents.AsNoTracking().ToList())
                    _cache[agent.Id] = agent;
                _loaded = true;
            }
        }

        public IEnumerable<Machine> GetAll()
        {
            EnsureLoaded();
            return _cache.Values;
        }

        public Machine? GetById(string id)
        {
            EnsureLoaded();
            return _cache.TryGetValue(id, out var m) ? m : null;
        }

        public void Add(Machine machine)
        {
            EnsureLoaded();
            _cache[machine.Id] = machine;

            using var db = _dbFactory.CreateDbContext();
            var existing = db.Agents.Find(machine.Id);
            if (existing == null)
            {
                db.Agents.Add(machine);
            }
            else
            {
                existing.Name = machine.Name;
                existing.IpAddress = machine.IpAddress;
                existing.IsOnline = machine.IsOnline;
                existing.LastSeen = machine.LastSeen;
            }
            db.SaveChanges();
        }

        public void Remove(string id)
        {
            EnsureLoaded();
            _cache.TryRemove(id, out _);

            using var db = _dbFactory.CreateDbContext();
            var existing = db.Agents.Find(id);
            if (existing != null)
            {
                db.Agents.Remove(existing);
                db.SaveChanges();
            }
        }

        public IEnumerable<Machine> Search(string keyword) =>
            GetAll().Where(m =>
                m.Name.Contains(keyword, StringComparison.OrdinalIgnoreCase) ||
                m.IpAddress.Contains(keyword));
    }
}