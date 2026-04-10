using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using RemoteSupport.Models;

namespace RemoteSupport.Repositories
{
    public class KeyLogRepository
    {
        private const int MaxEntries = 10_000;
        private readonly ConcurrentQueue<KeyLog> _queue = new();

        public void Add(KeyLog entry)
        {
            _queue.Enqueue(entry);
            // Trim oldest entries when limit exceeded
            while (_queue.Count > MaxEntries)
                _queue.TryDequeue(out _);
        }

        public IEnumerable<KeyLog> GetAll() =>
            _queue.ToArray().Reverse();

        public IEnumerable<KeyLog> GetByMachine(string machineId) =>
            _queue.Where(l => string.Equals(l.MachineId, machineId, StringComparison.OrdinalIgnoreCase))
                  .OrderByDescending(l => l.ReceivedAt);
    }
}
