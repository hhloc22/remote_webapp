import { useCallback, useEffect, useMemo, useState } from "react";
import { Power, RefreshCw, AlertTriangle, CheckCircle, Cpu, HardDrive, MemoryStick, Loader2, Lock } from "lucide-react";
import { apiUrl, authFetch } from "../../config/apiConfig";
import { useAuth } from "../../context/AuthContext";

type CommandStatus = "idle" | "confirming" | "sending" | "done";

interface SystemInfo {
  os: string;
  hostname: string;
  uptime: string;
  cpu: string;
  cpuUsage: number;
  ram: string;
  ramUsage: number;
  disk: string;
  diskUsage: number;
  ip: string;
  lastBoot: string;
  error?: string;
}

type SystemControlProps = {
  machineName: string;
  machineIp: string;
  machineId: string;
};

export function SystemControl({ machineName, machineIp, machineId }: SystemControlProps) {
  const { isAdmin } = useAuth();
  const [pendingCommand, setPendingCommand] = useState<"restart" | "shutdown" | null>(null);
  const [commandStatus, setCommandStatus] = useState<CommandStatus>("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [infoError, setInfoError] = useState("");
  const [systemInfo, setSystemInfo] = useState<SystemInfo>({
    os: "Loading...",
    hostname: machineName,
    uptime: "-",
    cpu: "-",
    cpuUsage: 0,
    ram: "-",
    ramUsage: 0,
    disk: "-",
    diskUsage: 0,
    ip: machineIp,
    lastBoot: "-",
  });

  const fetchSystemInfo = useCallback(async () => {
    setLoadingInfo(true);
    setInfoError("");
    try {
      const res = await authFetch(apiUrl(`/agent/${machineId}/system-info`));
      if (!res.ok) {
        setInfoError(`HTTP ${res.status}: ${await res.text()}`);
        return;
      }

      const data = await res.json();
      setSystemInfo({
        os: String(data.os ?? data.OS ?? "Unknown"),
        hostname: String(data.hostname ?? data.Hostname ?? machineName),
        uptime: String(data.uptime ?? data.Uptime ?? "-"),
        cpu: String(data.cpu ?? data.CPU ?? "Unknown"),
        cpuUsage: Number(data.cpuUsage ?? data.CpuUsage ?? 0),
        ram: String(data.ram ?? data.Ram ?? "-"),
        ramUsage: Number(data.ramUsage ?? data.RamUsage ?? 0),
        disk: String(data.disk ?? data.Disk ?? "-"),
        diskUsage: Number(data.diskUsage ?? data.DiskUsage ?? 0),
        ip: String(data.ip ?? data.Ip ?? machineIp),
        lastBoot: String(data.lastBoot ?? data.LastBoot ?? "-"),
        error: data.error ? String(data.error) : undefined,
      });
    } catch (e: unknown) {
      setInfoError(e instanceof Error ? e.message : "Failed to load system info");
    } finally {
      setLoadingInfo(false);
    }
  }, [machineId, machineIp, machineName]);

  useEffect(() => {
    fetchSystemInfo();
  }, [fetchSystemInfo]);

  const sendCommand = (cmd: "restart" | "shutdown") => {
    if (!isAdmin) return;
    setPendingCommand(cmd);
    setCommandStatus("confirming");
  };

  const confirmCommand = async () => {
    if (!pendingCommand || !isAdmin) return;

    setCommandStatus("sending");
    setStatusMessage(`Sending ${pendingCommand} command to ${machineName}...`);

    try {
      const endpoint = pendingCommand === "restart"
        ? apiUrl(`/agent/${machineId}/system/restart`)
        : apiUrl(`/agent/${machineId}/system/shutdown`);

      const res = await authFetch(endpoint, { method: "POST" });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setCommandStatus("done");
        setStatusMessage(data.message || `Failed to send ${pendingCommand} command.`);
        return;
      }

      setCommandStatus("done");
      setStatusMessage(
        pendingCommand === "restart"
          ? `${machineName} is restarting. Connection will resume in ~60 seconds.`
          : `${machineName} is shutting down. Machine will be offline shortly.`
      );
      setTimeout(() => {
        fetchSystemInfo();
      }, 2500);
    } catch (e: unknown) {
      setCommandStatus("done");
      setStatusMessage(e instanceof Error ? e.message : "Failed to send command");
    }
  };

  const cancelCommand = () => {
    setPendingCommand(null);
    setCommandStatus("idle");
    setStatusMessage("");
  };

  const reset = () => {
    setPendingCommand(null);
    setCommandStatus("idle");
    setStatusMessage("");
  };

  const cpuUsage = useMemo(() => Math.max(0, Math.min(100, systemInfo.cpuUsage)), [systemInfo.cpuUsage]);
  const ramUsage = useMemo(() => Math.max(0, Math.min(100, systemInfo.ramUsage)), [systemInfo.ramUsage]);
  const diskUsage = useMemo(() => Math.max(0, Math.min(100, systemInfo.diskUsage)), [systemInfo.diskUsage]);

  return (
    <div className="flex flex-col gap-5">
      <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1e2130] flex items-center gap-2">
          <Cpu className="w-4 h-4 text-blue-400" />
          <span className="text-sm text-white">System Information — {machineName}</span>
          <button
            onClick={fetchSystemInfo}
            disabled={loadingInfo}
            className="ml-auto flex items-center gap-1 text-xs px-2 py-1 rounded-md
                       bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130]
                       text-[#8b95a8] hover:text-white transition-colors disabled:opacity-40"
          >
            {loadingInfo ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Refresh
          </button>
        </div>
        {infoError && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-300 text-sm">
            {infoError}
          </div>
        )}
        {systemInfo.error && !infoError && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300 text-sm">
            Agent error: {systemInfo.error}
          </div>
        )}
        <div className="grid grid-cols-2 gap-0">
          {[
            { label: "Operating System", value: systemInfo.os },
            { label: "Hostname", value: systemInfo.hostname },
            { label: "IP Address", value: systemInfo.ip },
            { label: "Last Boot", value: systemInfo.lastBoot },
            { label: "Uptime", value: systemInfo.uptime },
            { label: "Processor", value: systemInfo.cpu },
            { label: "Memory", value: systemInfo.ram },
            { label: "Storage", value: systemInfo.disk },
          ].map((item, i) => (
            <div key={i} className="flex items-center gap-3 px-5 py-3 border-b border-[#1e2130]/50 last:border-0">
              <span className="text-xs text-[#4a5568] w-32 shrink-0">{item.label}</span>
              <span className="text-sm text-[#8b95a8] font-mono">{item.value}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "CPU Usage", value: cpuUsage, color: "bg-blue-500", icon: <Cpu className="w-4 h-4 text-blue-400" /> },
          { label: "RAM Usage", value: ramUsage, color: "bg-violet-500", icon: <MemoryStick className="w-4 h-4 text-violet-400" /> },
          { label: "Disk Usage", value: diskUsage, color: "bg-amber-500", icon: <HardDrive className="w-4 h-4 text-amber-400" /> },
        ].map((res, i) => (
          <div key={i} className="bg-[#0f1117] border border-[#1e2130] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {res.icon}
                <span className="text-sm text-[#8b95a8]">{res.label}</span>
              </div>
              <span className="text-sm text-white font-mono">{res.value}%</span>
            </div>
            <div className="h-2 bg-[#1a1f2e] rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${res.color}`} style={{ width: `${res.value}%` }} />
            </div>
          </div>
        ))}
      </div>

      <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <AlertTriangle className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-[#8b95a8]">System commands — use with caution</p>
        </div>

        {!isAdmin && (
          <div className="flex items-center gap-2 p-3.5 bg-[#1a1f2e] border border-[#1e2130] rounded-lg text-[#8b95a8] text-sm">
            <Lock className="w-4 h-4 shrink-0" />
            Restart / Shutdown chỉ dành cho tài khoản admin.
          </div>
        )}

        {isAdmin && commandStatus === "idle" && (
          <div className="flex gap-3">
            <button
              onClick={() => sendCommand("restart")}
              className="flex items-center gap-2.5 px-5 py-3 bg-amber-600/15 hover:bg-amber-600/25 border border-amber-500/30 rounded-xl text-amber-400 transition-colors text-sm"
            >
              <RefreshCw className="w-4 h-4" />
              Restart
            </button>
            <button
              onClick={() => sendCommand("shutdown")}
              className="flex items-center gap-2.5 px-5 py-3 bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 rounded-xl text-red-400 transition-colors text-sm"
            >
              <Power className="w-4 h-4" />
              Shutdown
            </button>
          </div>
        )}

        {isAdmin && commandStatus === "confirming" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 p-3.5 bg-amber-500/10 border border-amber-500/20 rounded-lg">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <p className="text-sm text-amber-300">
                Are you sure you want to <strong>{pendingCommand}</strong> <span className="font-mono">{machineName}</span>? This will interrupt all active sessions.
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={confirmCommand}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm transition-colors text-white ${
                  pendingCommand === "restart" ? "bg-amber-600 hover:bg-amber-700" : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {pendingCommand === "restart" ? <RefreshCw className="w-4 h-4" /> : <Power className="w-4 h-4" />}
                Confirm {pendingCommand}
              </button>
              <button
                onClick={cancelCommand}
                className="px-4 py-2.5 bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white transition-colors text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {isAdmin && commandStatus === "sending" && (
          <div className="flex items-center gap-3 p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-lg">
            <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
            <p className="text-sm text-blue-300">{statusMessage}</p>
          </div>
        )}

        {isAdmin && commandStatus === "done" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 p-3.5 bg-emerald-500/10 border border-emerald-500/20 rounded-lg">
              <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
              <p className="text-sm text-emerald-300">{statusMessage}</p>
            </div>
            <button
              onClick={reset}
              className="self-start px-4 py-2 bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white transition-colors text-sm"
            >
              Back
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
