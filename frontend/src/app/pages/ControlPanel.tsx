import { useState } from "react";
import { useNavigate } from "react-router";
import { Monitor, Activity, Camera, Keyboard, FolderDown, Video, Settings, ChevronRight, AlertCircle, LogOut } from "lucide-react";
import { useAppContext } from "../context/AppContext";
import { ProcessManager } from "../components/control/ProcessManager";
import { Screenshot } from "../components/control/Screenshot";
import { Keylogger } from "../components/control/Keylogger";
import { DownloadFile } from "../components/control/DownloadFile";
import { Webcam } from "../components/control/Webcam";
import { SystemControl } from "../components/control/SystemControl";

type Tab = "process" | "screenshot" | "keylogger" | "download" | "webcam" | "system";

const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "process", label: "Procs & Apps", icon: <Activity className="w-4 h-4" /> },
  { id: "screenshot", label: "Screenshot", icon: <Camera className="w-4 h-4" /> },
  { id: "keylogger", label: "Keylogger", icon: <Keyboard className="w-4 h-4" /> },
  { id: "download", label: "Download", icon: <FolderDown className="w-4 h-4" /> },
  { id: "webcam", label: "Webcam", icon: <Video className="w-4 h-4" /> },
  { id: "system", label: "System", icon: <Settings className="w-4 h-4" /> },
];

export function ControlPanel() {
  const navigate = useNavigate();
  const { connectedSessions, activeSessionId, setActiveSession, disconnectSession } = useAppContext();
  const [activeTab, setActiveTab] = useState<Tab>("process");

  const handleDisconnect = () => {
    if (activeSessionId) {
      disconnectSession(activeSessionId);
    }
    // If no sessions remain, navigate() will be handled by the empty-state guard above
  };

  const activeSession = connectedSessions.find((s) => s.machineId === activeSessionId);

  if (connectedSessions.length === 0) {
    return (
      <div className="flex-1 bg-[#0a0c10] flex flex-col items-center justify-center gap-4">
        <div className="w-16 h-16 rounded-2xl bg-[#141720] border border-[#1e2130] flex items-center justify-center">
          <AlertCircle className="w-8 h-8 text-[#4a5568]" />
        </div>
        <div className="text-center">
          <h3 className="text-white">No Active Sessions</h3>
          <p className="text-[#4a5568] text-sm mt-1">Connect to a machine from the dashboard to start controlling it.</p>
        </div>
        <button
          onClick={() => navigate("/")}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm transition-colors"
        >
          Go to Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-[#0a0c10] min-h-screen flex flex-col overflow-hidden">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 px-8 py-4 border-b border-[#1e2130] bg-[#0a0c10]">
        <button
          onClick={() => navigate("/")}
          className="text-[#4a5568] hover:text-[#8b95a8] text-sm transition-colors"
        >
          Devices
        </button>
        <ChevronRight className="w-3.5 h-3.5 text-[#2a3040]" />
        <span className="text-white text-sm">{activeSession?.machineName ?? "—"}</span>
        <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
          Connected
        </span>
        <span className="ml-1 text-xs text-[#4a5568] font-mono">{activeSession?.machineIp}</span>
      </div>

      {/* Session switcher (if multiple) */}
      {connectedSessions.length > 1 && (
        <div className="flex items-center gap-2 px-8 py-3 border-b border-[#1e2130] bg-[#0f1117] overflow-x-auto">
          <span className="text-xs text-[#4a5568] shrink-0">Sessions:</span>
          {connectedSessions.map((session) => (
            <button
              key={session.machineId}
              onClick={() => setActiveSession(session.machineId)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors shrink-0 ${
                session.machineId === activeSessionId
                  ? "bg-emerald-600/20 text-emerald-400 border border-emerald-500/20"
                  : "bg-[#1a1f2e] text-[#8b95a8] hover:text-white border border-[#1e2130]"
              }`}
            >
              <Monitor className="w-3 h-3" />
              {session.machineName}
              <span className="font-mono text-[#4a5568]">{session.machineIp}</span>
            </button>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 px-8 py-3 border-b border-[#1e2130] bg-[#0a0c10] overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors shrink-0 ${
              activeTab === tab.id
                ? "bg-blue-600/20 text-blue-400 border border-blue-500/20"
                : "text-[#4a5568] hover:text-[#8b95a8] hover:bg-[#1a1f2e]"
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
        <div className="ml-auto shrink-0 pl-4">
          <button
            onClick={handleDisconnect}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors text-red-400 hover:text-red-300 hover:bg-red-500/10 border border-red-500/20 hover:border-red-500/40"
          >
            <LogOut className="w-4 h-4" />
            Disconnect
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 px-8 py-6 overflow-y-auto">
        {activeSession ? (
          <>
            {activeTab === "process" && (
              <ProcessManager machineName={activeSession.machineName} machineId={activeSession.machineId} />
            )}
            {activeTab === "screenshot" && (
              <Screenshot machineName={activeSession.machineName} machineId={activeSession.machineId} />
            )}
            {activeTab === "keylogger" && <Keylogger machineName={activeSession.machineName} machineId={activeSession.machineId} />}
            {activeTab === "download" && <DownloadFile machineName={activeSession.machineName} machineId={activeSession.machineId} />}
            {activeTab === "webcam" && <Webcam machineName={activeSession.machineName} machineId={activeSession.machineId} />}
            {activeTab === "system" && (
              <SystemControl machineName={activeSession.machineName} machineIp={activeSession.machineIp} machineId={activeSession.machineId} />
            )}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <p className="text-[#4a5568] text-sm">Select a session from the sidebar to begin.</p>
          </div>
        )}
      </div>
    </div>
  );
}
