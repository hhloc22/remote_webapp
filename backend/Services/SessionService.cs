using System;
using System.Collections.Generic;
using RemoteSupport.Models;
using RemoteSupport.Repositories;

namespace RemoteSupport.Services
{
    public class SessionService
    {
        private readonly SessionRepository _repo;

        public SessionService(SessionRepository repo) => _repo = repo;

        public IEnumerable<Session> GetAll() => _repo.GetAll();

        public Session GetById(string id) => _repo.GetById(id);

        public void Add(Session session) => _repo.Add(session);

        public void Remove(string id) => _repo.Remove(id);

        public IEnumerable<Session> GetActive() => _repo.GetActive();
    }
}