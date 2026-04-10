using System;
using System.Collections.Generic;
using RemoteSupport.Models;
using RemoteSupport.Repositories;

namespace RemoteSupport.Services
{
    public class MachineService
    {
        private readonly MachineRepository _repo;

        public MachineService(MachineRepository repo) => _repo = repo;

        public IEnumerable<Machine> GetAll() => _repo.GetAll();

        public Machine GetById(string id) => _repo.GetById(id);

        public void Add(Machine machine) => _repo.Add(machine);

        public void Remove(string id) => _repo.Remove(id);

        public IEnumerable<Machine> Search(string keyword) => _repo.Search(keyword);

        public void SetOnline(string id, bool isOnline)
        {
            var m = _repo.GetById(id);
            if (m != null)
            {
                m.IsOnline = isOnline;
                m.LastSeen = DateTime.UtcNow;
                _repo.Add(m);
            }
        }

        public void UpdateLastSeen(string id)
        {
            var m = _repo.GetById(id);
            if (m != null)
            {
                m.LastSeen = DateTime.UtcNow;
                _repo.Add(m);
            }
        }
    }
}