// Format ISO date string to 'HH:mm:ss dd/MM/yyyy'
function formatDateTime(dt: string) {
  const d = new Date(dt);
  if (isNaN(d.getTime())) return dt;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
import { useState, useEffect, useCallback, useRef } from "react";
import { HubConnectionBuilder, HttpTransportType, HubConnectionState } from "@microsoft/signalr";
import { useAppContext } from "../context/AppContext";
import { useNavigate } from "react-router";
import { Search, Plus, Trash2, Monitor, Wifi, WifiOff, X, RefreshCw, Loader2 } from "lucide-react";
import { apiUrl, getHubUrlCandidates, getAccessToken } from "../config/apiConfig";

type Machine = {
  id: string;
  name: string;
  ipAddress: string;
  isOnline: boolean;
  lastSeen: string;
};

type DashboardStats = {
  totalMachines: number;
  onlineMachines: number;
  activeSessions: number;
};

function AddMachineModal({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({ name: "", ip: "", status: "Online" as "Online" | "Offline" });
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // TODO: Gọi API thêm máy ở đây nếu muốn
    setError("Adding machine is not implemented yet.");
    // onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-[#141720] border border-[#1e2130] rounded-xl w-full max-w-md mx-4 shadow-2xl">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#1e2130]">
          <h3 className="text-white">Add New Machine</h3>
          <button onClick={onClose} className="text-[#4a5568] hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm text-[#8b95a8]">Machine Name</label>
            <input
              type="text"
              placeholder="e.g. PC-05"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="bg-[#0f1117] border border-[#1e2130] rounded-lg px-3 py-2.5 text-white text-sm placeholder-[#4a5568] focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm text-[#8b95a8]">IP Address</label>
            <input
              type="text"
              placeholder="e.g. 192.168.1.200"
              value={form.ip}
              onChange={(e) => setForm({ ...form, ip: e.target.value })}
              className="bg-[#0f1117] border border-[#1e2130] rounded-lg px-3 py-2.5 text-white text-sm placeholder-[#4a5568] focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm text-[#8b95a8]">Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as "Online" | "Offline" })}
              className="bg-[#0f1117] border border-[#1e2130] rounded-lg px-3 py-2.5 text-white text-sm focus:outline-none focus:border-blue-500 transition-colors"
            >
              <option value="Online">Online</option>
              <option value="Offline">Offline</option>
            </select>
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-lg border border-[#1e2130] text-[#8b95a8] hover:text-white hover:border-[#2a3040] transition-colors text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors text-sm"
            >
              Add Machine
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


export function Dashboard() {
  const navigate = useNavigate();
  const { connectMachine, connectedSessions, disconnectSession } = useAppContext();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [stats, setStats] = useState<DashboardStats>({ totalMachines: 0, onlineMachines: 0, activeSessions: 0 });
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectingMachineId, setConnectingMachineId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  const statusHubRef = useRef<import("@microsoft/signalr").HubConnection | null>(null);

  // Subscribe to real-time machine status changes from the backend hub
  useEffect(() => {
    let stopped = false;

    const onStatusChanged = (machineId: string, isOnline: boolean) => {
      setMachines((prev) =>
        prev.map((m) => (m.id === machineId ? { ...m, isOnline } : m))
      );
      setMachines((currentMachines) => {
        const onlineCount = currentMachines.filter(m => m.isOnline).length;
        setStats((prev) => ({ ...prev, onlineMachines: onlineCount }));
        return currentMachines;
      });
      if (!isOnline) {
        disconnectSession(machineId);
      }
    };

    const tryConnect = async () => {
      const candidates = getHubUrlCandidates();
      for (const url of candidates) {
        if (stopped) return;
        const conn = new HubConnectionBuilder()
          .withUrl(url, {
            transport: HttpTransportType.WebSockets,
            skipNegotiation: true,
            accessTokenFactory: getAccessToken,
          })
          .withAutomaticReconnect()
          .build();

        conn.on("OnMachineStatusChanged", onStatusChanged);

        try {
          await conn.start();
          if (stopped) { await conn.stop(); return; }
          statusHubRef.current = conn;
          return;
        } catch {
          try { await conn.stop(); } catch { /* ignore */ }
          // try next candidate
        }
      }
      console.warn("[Dashboard] Could not connect to status hub with any candidate URL");
    };

    tryConnect();

    return () => {
      stopped = true;
      statusHubRef.current?.stop();
      statusHubRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDashboardData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);

    try {
      const [machinesRes, statsRes] = await Promise.all([
        fetch(apiUrl("/machines")),
        fetch(apiUrl("/dashboard/stats")),
      ]);

      if (!machinesRes.ok || !statsRes.ok)
        throw new Error("Failed to load data from backend");

      const [machinesData, statsData] = await Promise.all([
        machinesRes.json(),
        statsRes.json(),
      ]);

      setMachines(Array.isArray(machinesData) ? machinesData : []);
      setStats(statsData);
    } catch {
      setError("Failed to load data from backend");
    } finally {
      if (!silent) setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData(false);
  }, [loadDashboardData]);

  const filtered = machines.filter(
    (m) =>
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.ipAddress.includes(search)
  );

  // Khi nhấn Connect, gửi yêu cầu đến agent và chờ phê duyệt
  const handleConnect = async (machine: Machine) => {
    const hub = statusHubRef.current;
    if (!hub || hub.state !== HubConnectionState.Connected) {
      setConnectError("Chưa kết nối được đến server. Vui lòng thử lại.");
      return;
    }

    setConnectingMachineId(machine.id);
    setConnectError(null);

    // eslint-disable-next-line prefer-const
    let timeoutId: ReturnType<typeof setTimeout>;

    const cleanup = () => {
      clearTimeout(timeoutId);
      hub.off("OnConnectApproved", onApproved);
      hub.off("OnConnectRejected", onRejected);
    };

    const onApproved = (approvedMachineId: string) => {
      if (approvedMachineId !== machine.id) return;
      cleanup();
      setConnectingMachineId(null);
      connectMachine({
        id: machine.id,
        name: machine.name,
        ip: machine.ipAddress,
        status: machine.isOnline ? "Online" : "Offline",
        lastSeen: machine.lastSeen,
      });
      navigate("/control");
    };

    const onRejected = (rejectedMachineId: string, reason: string) => {
      if (rejectedMachineId !== machine.id) return;
      cleanup();
      setConnectingMachineId(null);
      setConnectError(reason || "Agent từ chối kết nối.");
    };

    hub.on("OnConnectApproved", onApproved);
    hub.on("OnConnectRejected", onRejected);

    // Timeout phía client: 20 giây (agent có 15 giây để phản hồi)
    timeoutId = setTimeout(() => {
      cleanup();
      setConnectingMachineId(null);
      setConnectError("Hết thời gian chờ phản hồi từ agent.");
    }, 20000);

    try {
      await hub.invoke("RequestConnect", machine.id);
    } catch {
      cleanup();
      setConnectingMachineId(null);
      setConnectError("Không thể gửi yêu cầu kết nối đến server.");
    }
  };
  const handleDelete = async (id: string) => {
    if (confirm("Are you sure you want to remove this machine?")) {
      try {
        const res = await fetch(apiUrl(`/machines/${id}`), { method: "DELETE" });
        if (res.ok) {
          setMachines(machines => machines.filter(m => m.id !== id));
          // Cập nhật lại thống kê
          const statsRes = await fetch(apiUrl("/dashboard/stats"));
          if (statsRes.ok) setStats(await statsRes.json());
        } else {
          alert("Failed to delete machine on backend.");
        }
      } catch {
        alert("Error deleting machine.");
      }
    }
  };

  if (loading) return <div className="text-white p-8">Loading...</div>;
  if (error) return <div className="text-red-400 p-8">{error}</div>;

  return (
    <div className="flex-1 bg-[#0a0c10] min-h-screen overflow-y-auto">
      {/* Header */}
      <div className="px-8 pt-8 pb-6 border-b border-[#1e2130]">
        <h1 className="text-white">Dashboard</h1>
        <p className="text-[#8b95a8] text-sm mt-1">Manage and connect to your remote machines</p>
      </div>

      <div className="px-8 py-6 flex flex-col gap-6">
        {/* Stats Cards */}
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-[#141720] border border-[#1e2130] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-[#8b95a8]">Total Machines</span>
              <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
                <Monitor className="w-4 h-4 text-blue-400" />
              </div>
            </div>
            <p className="text-3xl text-white">{stats.totalMachines}</p>
            <p className="text-xs text-[#4a5568] mt-1">Registered devices</p>
          </div>
          <div className="bg-[#141720] border border-[#1e2130] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-[#8b95a8]">Online Now</span>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                <Wifi className="w-4 h-4 text-emerald-400" />
              </div>
            </div>
            <p className="text-3xl text-white">{stats.onlineMachines}</p>
            <p className="text-xs text-[#4a5568] mt-1">Machines reachable</p>
          </div>
          <div className="bg-[#141720] border border-[#1e2130] rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-[#8b95a8]">Connected</span>
              <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center">
                <WifiOff className="w-4 h-4 text-violet-400" />
              </div>
            </div>
            <p className="text-3xl text-white">{stats.activeSessions}</p>
            <p className="text-xs text-[#4a5568] mt-1">Active sessions</p>
          </div>
        </div>

        {/* Search + Add */}
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#4a5568]" />
            <input
              type="text"
              placeholder="Search by name or IP address..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-[#141720] border border-[#1e2130] rounded-lg pl-9 pr-4 py-2.5 text-white text-sm placeholder-[#4a5568] focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>
          <button
            onClick={() => {
              setRefreshing(true);
              loadDashboardData(true);
            }}
            disabled={refreshing}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#1a1f2e] hover:bg-[#1e2535]
                       border border-[#1e2130] text-[#8b95a8] hover:text-white rounded-lg
                       text-sm transition-colors shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add Machine
          </button>
        </div>

        {/* Connect error banner */}
        {connectError && (
          <div className="flex items-center justify-between px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400 text-sm">
            <span>{connectError}</span>
            <button onClick={() => setConnectError(null)} className="text-red-400 hover:text-red-300 ml-4 shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Table */}
        <div className="bg-[#141720] border border-[#1e2130] rounded-xl overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-[#1e2130]">
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">Name</th>
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">IP Address</th>
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">Status</th>
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">Last Seen</th>
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-center py-10 text-[#4a5568] text-sm">
                    No machines found.
                  </td>
                </tr>
              )}
              {filtered.map((machine, i) => {
                const isConnected = connectedSessions.some((s) => s.machineId === machine.id);
                return (
                  <tr
                    key={machine.id}
                    className={`border-b border-[#1e2130] last:border-0 hover:bg-[#1a1f2e]/50 transition-colors ${i % 2 === 0 ? "" : "bg-[#111420]/30"}`}
                  >
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-md bg-[#1a1f2e] flex items-center justify-center">
                          <Monitor className="w-3.5 h-3.5 text-blue-400" />
                        </div>
                        <span className="text-white text-sm">{machine.name}</span>
                        {machine.isOnline && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
                            online
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="text-[#8b95a8] text-sm font-mono">{machine.ipAddress}</span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            machine.isOnline ? "bg-emerald-500" : "bg-[#4a5568]"
                          }`}
                        />
                        <span
                          className={`text-sm ${
                            machine.isOnline ? "text-emerald-400" : "text-[#4a5568]"
                          }`}
                        >
                          {machine.isOnline ? "Online" : "Offline"}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="text-[#8b95a8] text-sm">{formatDateTime(machine.lastSeen)}</span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        {isConnected ? (
                          <button
                            className="px-3.5 py-1.5 rounded-lg text-sm bg-emerald-600/20 text-emerald-400 border border-emerald-500/20 cursor-not-allowed"
                            disabled
                          >
                            Connected
                          </button>
                        ) : connectingMachineId === machine.id ? (
                          <button
                            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-sm bg-blue-600/50 text-blue-300 cursor-wait"
                            disabled
                          >
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Đang chờ...
                          </button>
                        ) : (
                          <button
                            onClick={() => handleConnect(machine)}
                            className="px-3.5 py-1.5 rounded-lg text-sm transition-colors bg-blue-600 hover:bg-blue-700 text-white"
                          >
                            Connect
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(machine.id)}
                          className="p-1.5 rounded-lg text-[#4a5568] hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showAddModal && <AddMachineModal onClose={() => setShowAddModal(false)} />}
    </div>
  );
}
