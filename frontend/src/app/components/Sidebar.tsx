import { Monitor, LayoutDashboard, LogOut, User, Wifi, X } from "lucide-react";
import { useNavigate, useLocation } from "react-router";
import { useAppContext } from "../context/AppContext";

export function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { connectedSessions, activeSessionId, setActiveSession, disconnectSession, currentUser, signOut } = useAppContext();

  const isDashboard = location.pathname === "/";

  const handleSessionClick = (machineId: string) => {
    setActiveSession(machineId);
    navigate("/control");
  };

  const handleDisconnect = (e: React.MouseEvent, machineId: string) => {
    e.stopPropagation();
    disconnectSession(machineId);
    if (connectedSessions.length <= 1) {
      navigate("/");
    }
  };

  const handleSignOut = () => {
    signOut();
    navigate("/");
  };

  return (
    <aside className="flex flex-col w-60 min-h-screen bg-[#0f1117] border-r border-[#1e2130] shrink-0">
      {/* Logo */}
      <div
        className="flex items-center gap-2.5 px-5 py-5 border-b border-[#1e2130] cursor-pointer select-none hover:opacity-80 transition"
        onClick={() => {
          if (location.pathname === "/") {
            window.location.reload();
          } else {
            navigate("/");
          }
        }}
        title="Go to Dashboard"
      >
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shrink-0">
          <Wifi className="w-4 h-4 text-white" />
        </div>
        <span className="text-white font-semibold tracking-tight">Remote Hub</span>
      </div>

      {/* Nav */}
      <nav className="flex flex-col gap-1 px-3 pt-4 flex-1 overflow-y-auto">
        {/* Devices */}
        <button
          onClick={() => navigate("/")}
          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg w-full text-left transition-colors ${
            isDashboard
              ? "bg-blue-600/20 text-blue-400"
              : "text-[#8b95a8] hover:text-white hover:bg-[#1a1f2e]"
          }`}
        >
          <LayoutDashboard className="w-4 h-4 shrink-0" />
          <span className="text-sm">Devices</span>
        </button>

        {/* Connected Sessions */}
        {connectedSessions.length > 0 && (
          <div className="mt-4">
            <p className="text-[10px] uppercase tracking-widest text-[#4a5568] px-3 mb-2">
              Connected Sessions
            </p>
            <div className="flex flex-col gap-0.5">
              {connectedSessions.map((session) => {
                const isActive = activeSessionId === session.machineId && !isDashboard;
                return (
                  <button
                    key={session.machineId}
                    onClick={() => handleSessionClick(session.machineId)}
                    className={`group flex items-center gap-2.5 px-3 py-2 rounded-lg w-full text-left transition-colors ${
                      isActive
                        ? "bg-emerald-600/20 text-emerald-400"
                        : "text-[#8b95a8] hover:text-white hover:bg-[#1a1f2e]"
                    }`}
                  >
                    <div className="relative shrink-0">
                      <Monitor className="w-4 h-4" />
                      <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-[#0f1117]" />
                    </div>
                    <span className="text-sm flex-1 truncate">{session.machineName}</span>
                    <span
                      onClick={(e) => handleDisconnect(e, session.machineId)}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-red-500/20 hover:text-red-400 transition-all"
                    >
                      <X className="w-3 h-3" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* User + Sign Out */}
      <div className="border-t border-[#1e2130] px-3 py-4 flex flex-col gap-1">
        <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shrink-0">
            <User className="w-3.5 h-3.5 text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-white truncate">{currentUser.name}</p>
            <p className="text-[11px] text-[#4a5568] truncate">{currentUser.email}</p>
          </div>
        </div>
        <button
          onClick={handleSignOut}
          className="flex items-center gap-2.5 px-3 py-2 rounded-lg w-full text-left text-[#8b95a8] hover:text-red-400 hover:bg-red-500/10 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span className="text-sm">Sign Out</span>
        </button>
      </div>
    </aside>
  );
}
