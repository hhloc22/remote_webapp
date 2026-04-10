using System.Collections.Generic;
using RemoteSupport.Models;
using RemoteSupport.Repositories;

namespace RemoteSupport.Services
{
    public class KeyLogService
    {
        private readonly KeyLogRepository _repo;

        public KeyLogService(KeyLogRepository repo) => _repo = repo;

        public void Add(KeyLog entry) => _repo.Add(entry);

        public IEnumerable<KeyLog> GetAll() => _repo.GetAll();

        public IEnumerable<KeyLog> GetByMachine(string machineId) =>
            _repo.GetByMachine(machineId);
    }
}
