using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using RemoteSupport.Models;

namespace RemoteSupport.Repositories
{
    public class SessionRepository
    {
        private readonly ConcurrentDictionary<string, Session> _sessions = new();

        public IEnumerable<Session> GetAll() => _sessions.Values;

        public Session GetById(string id) => _sessions.TryGetValue(id, out var s) ? s : null;

        public void Add(Session session) => _sessions[session.Id] = session;

        public void Remove(string id) => _sessions.TryRemove(id, out _);

        public IEnumerable<Session> GetActive() => _sessions.Values.Where(s => s.IsActive);
    }
}