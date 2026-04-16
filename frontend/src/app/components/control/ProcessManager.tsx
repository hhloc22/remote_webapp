import { useState, useEffect } from "react";
import { Search, RefreshCw } from "lucide-react";

interface Process {
  id: number;
  name: string;
  memory: number;
}

interface ApplicationItem {
  name: string;
  version: string;
  status: "Running" | "Installed";
  runningPid?: number | null;
  executablePath?: string;
}

type ViewMode = "processes" | "apps";

type ProcessManagerProps = { machineName: string; machineId?: string };
export function ProcessManager({ machineName, machineId }: ProcessManagerProps) {
  const [view, setView] = useState<ViewMode>("processes");
  const [processes, setProcesses] = useState<Process[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [showStartModal, setShowStartModal] = useState(false);
  const [filePath, setFilePath] = useState("");
  const [starting, setStarting] = useState(false);
  const [stoppingPid, setStoppingPid] = useState<number | null>(null);

  // Lấy danh sách process từ backend
  const fetchProcesses = async () => {
    if (!machineId) return;
    setRefreshing(true);
    try {
      const res = await fetch(`http://Onlycol:5000/api/agent/${machineId}/processes`);
      if (res.ok) {
        const data = await res.json();
        setProcesses(
          Array.isArray(data)
            ? data.map((p) => ({
                id: Number(p.id ?? p.Id ?? 0),
                name: String(p.name ?? p.Name ?? ""),
                memory: Number(p.memory ?? p.Memory ?? 0),
              }))
            : []
        );
      } else {
        setProcesses([]);
      }
    } catch {
      setProcesses([]);
    }
    setRefreshing(false);
  };

  const fetchApplications = async () => {
    if (!machineId) return;
    setRefreshing(true);
    try {
      const res = await fetch(`http://Onlycol:5000/api/agent/${machineId}/applications`);
      if (res.ok) {
        const data = await res.json();
        setApplications(
          Array.isArray(data)
            ? data.map((item) => ({
                name: String(item.name ?? item.Name ?? ""),
                version: String(item.version ?? item.Version ?? ""),
                status: String(item.status ?? item.Status ?? "Installed") === "Running" ? "Running" : "Installed",
                runningPid: item.runningPid ?? item.RunningPid ?? null,
                executablePath: String(item.executablePath ?? item.ExecutablePath ?? ""),
              }))
            : []
        );
      } else {
        setApplications([]);
      }
    } catch {
      setApplications([]);
    }
    setRefreshing(false);
  };

  useEffect(() => {
    fetchProcesses();
    // eslint-disable-next-line
  }, [machineId]);

  useEffect(() => {
    if (view === "apps") {
      fetchApplications();
    }
    // eslint-disable-next-line
  }, [view, machineId]);

  const filteredProcesses = processes.filter((p) => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) {
      return true;
    }

    return p.name.toLowerCase().includes(keyword) || String(p.id).includes(keyword);
  });

  const handleRefresh = () => {
    if (view === "apps") {
      fetchApplications();
      return;
    }
    fetchProcesses();
  };

  const filteredApplications = applications.filter((app) => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) {
      return true;
    }

    return app.name.toLowerCase().includes(keyword);
  });

  const handleStartProcess = async () => {
    if (!machineId || !filePath.trim()) {
      return;
    }

    setStarting(true);
    try {
      const res = await fetch(`http://Onlycol:5000/api/agent/${machineId}/processes/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filePath: filePath.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.message || "Không thể khởi động tiến trình.");
        return;
      }

      alert(`Khởi động thành công, PID mới là ${data.pid}`);
      setShowStartModal(false);
      setFilePath("");
      fetchProcesses();
    } catch {
      alert("Không thể khởi động tiến trình.");
    } finally {
      setStarting(false);
    }
  };

  const handleStopProcess = async (pid: number) => {
    if (!machineId) {
      return;
    }

    setStoppingPid(pid);
    try {
      const res = await fetch(`http://Onlycol:5000/api/agent/${machineId}/processes/${pid}/stop`, {
        method: "POST",
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.message || "Không thể dừng tiến trình.");
        return;
      }

      alert(`Xóa thành công tiến trình có PID ${data.pid}`);
      fetchProcesses();
    } catch {
      alert("Không thể dừng tiến trình.");
    } finally {
      setStoppingPid(null);
    }
  };

  const handleStartApplication = async (app: ApplicationItem) => {
    if (!machineId || !app.executablePath) {
      alert("Ung dung nay khong co duong dan thuc thi de khoi dong.");
      return;
    }

    setStarting(true);
    try {
      const res = await fetch(`http://Onlycol:5000/api/agent/${machineId}/applications/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ executablePath: app.executablePath }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.message || "Khong the khoi dong ung dung.");
        return;
      }

      alert(`Khởi động thành công, PID mới là ${data.pid}`);
      fetchApplications();
    } catch {
      alert("Khong the khoi dong ung dung.");
    } finally {
      setStarting(false);
    }
  };

  const handleStopApplication = async (pid: number) => {
    if (!machineId) {
      return;
    }

    setStoppingPid(pid);
    try {
      const res = await fetch(`http://Onlycol:5000/api/agent/${machineId}/applications/${pid}/stop`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.message || "Không thể đóng ứng dụng.");
        return;
      }

      alert(`Đóng thành công ứng dụng có PID ${data.pid}`);
      fetchApplications();
    } catch {
      alert("Không thể đóng ứng dụng.");
    } finally {
      setStoppingPid(null);
    }
  };

  return (
    <div className="flex flex-col gap-4 h-full">
      {/* Toolbar */}
      <div className="flex items-center gap-3">
        <div className="flex items-center bg-[#0f1117] border border-[#1e2130] rounded-lg p-1 shrink-0">
          <button
            onClick={() => setView("processes")}
            className={`px-3.5 py-1.5 rounded-md text-sm transition-colors ${
              view === "processes" ? "bg-blue-600 text-white" : "text-[#8b95a8] hover:text-white"
            }`}
          >
            Processes
          </button>
          <button
            onClick={() => setView("apps")}
            className={`px-3.5 py-1.5 rounded-md text-sm transition-colors ${
              view === "apps" ? "bg-blue-600 text-white" : "text-[#8b95a8] hover:text-white"
            }`}
          >
            Apps
          </button>
        </div>
        {view === "processes" && (
          <button
            onClick={() => setShowStartModal(true)}
            className="px-3.5 py-2 rounded-lg text-sm bg-blue-600 hover:bg-blue-700 text-white shrink-0 transition-colors"
          >
            Start Processes
          </button>
        )}
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#4a5568]" />
          <input
            type="text"
            placeholder={view === "apps" ? "Search application name.." : "Search process name/PID..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-[#0f1117] border border-[#1e2130] rounded-lg pl-9 pr-4 py-2 text-white text-sm placeholder-[#4a5568] focus:outline-none focus:border-blue-500 transition-colors"
          />
        </div>
        <button
          onClick={handleRefresh}
          className="flex items-center gap-2 px-3.5 py-2 bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white transition-colors text-sm shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>
      {/* Content */}
      {view === "processes" ? (
        <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden flex-1">
          <div className="overflow-y-auto max-h-[420px]">
            <table className="w-full">
              <thead className="sticky top-0 bg-[#0f1117]">
                <tr className="border-b border-[#1e2130]">
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">Name</th>
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">PID</th>
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">Memory</th>
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredProcesses.map((process) => (
                  <tr
                    key={process.id}
                    className="border-b border-[#1e2130]/50 last:border-0 hover:bg-[#1a1f2e]/40 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <span className="text-white text-sm font-mono">{process.name}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="text-[#8b95a8] text-sm font-mono">{process.id}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="text-[#8b95a8] text-sm">{(process.memory / 1024 / 1024).toFixed(1)} MB</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <button
                        onClick={() => handleStopProcess(process.id)}
                        disabled={stoppingPid === process.id}
                        className="px-3 py-1.5 rounded-lg text-sm bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {stoppingPid === process.id ? "Stopping..." : "Stop"}
                      </button>
                    </td>
                  </tr>
                ))}
                {filteredProcesses.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-10 text-[#4a5568] text-sm">
                      No processes found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden flex-1">
          <div className="overflow-y-auto max-h-[420px]">
            <table className="w-full">
              <thead className="sticky top-0 bg-[#0f1117]">
                <tr className="border-b border-[#1e2130]">
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">Name</th>
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">Version</th>
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">Status</th>
                  <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-[#4a5568]">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredApplications.map((app) => (
                  <tr
                    key={`${app.name}-${app.version}`}
                    className="border-b border-[#1e2130]/50 last:border-0 hover:bg-[#1a1f2e]/40 transition-colors"
                  >
                    <td className="px-5 py-3.5">
                      <span className="text-white text-sm">{app.name}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="text-[#8b95a8] text-sm">{app.version}</span>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className={`text-sm ${app.status === "Running" ? "text-emerald-400" : "text-[#8b95a8]"}`}>
                        {app.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      {app.status === "Running" && app.runningPid ? (
                        <button
                          onClick={() => handleStopApplication(app.runningPid as number)}
                          disabled={stoppingPid === app.runningPid}
                          className="px-3 py-1.5 rounded-lg text-sm bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20 disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {stoppingPid === app.runningPid ? "Stopping..." : "Stop"}
                        </button>
                      ) : (
                        <button
                          onClick={() => handleStartApplication(app)}
                          disabled={starting || !app.executablePath}
                          className="px-3 py-1.5 rounded-lg text-sm bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20 disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          Start
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredApplications.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-10 text-[#4a5568] text-sm">
                      No applications found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showStartModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-lg mx-4 rounded-xl border border-[#1e2130] bg-[#141720] shadow-2xl">
            <div className="px-6 py-5 border-b border-[#1e2130]">
              <h3 className="text-white text-lg">Start Process</h3>
              <p className="text-[#8b95a8] text-sm mt-1">Nhập đường dẫn file trên máy {machineName}.</p>
            </div>
            <div className="p-6 flex flex-col gap-4">
              <input
                type="text"
                placeholder="C:\\Windows\\System32\\cmd.exe"
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
                className="w-full bg-[#0f1117] border border-[#1e2130] rounded-lg px-4 py-3 text-white text-sm placeholder-[#4a5568] focus:outline-none focus:border-blue-500 transition-colors"
              />
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowStartModal(false);
                    setFilePath("");
                  }}
                  className="px-4 py-2.5 rounded-lg border border-[#1e2130] text-[#8b95a8] hover:text-white hover:border-[#2a3040] transition-colors text-sm"
                >
                  CLOSE
                </button>
                <button
                  type="button"
                  onClick={handleStartProcess}
                  disabled={starting || !filePath.trim()}
                  className="px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {starting ? "Starting..." : "START"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}