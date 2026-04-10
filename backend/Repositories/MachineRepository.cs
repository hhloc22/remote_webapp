using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using RemoteSupport.Models;

namespace RemoteSupport.Repositories
{
    public class MachineRepository
    {
        private readonly ConcurrentDictionary<string, Machine> _machines = new();

        public IEnumerable<Machine> GetAll() => _machines.Values;

        public Machine GetById(string id) => _machines.TryGetValue(id, out var m) ? m : null;

        public void Add(Machine machine) => _machines[machine.Id] = machine;

        public void Remove(string id) => _machines.TryRemove(id, out _);

        public IEnumerable<Machine> Search(string keyword) =>
            _machines.Values.Where(m => m.Name.Contains(keyword, System.StringComparison.OrdinalIgnoreCase) ||
                                        m.IpAddress.Contains(keyword));
    }
}