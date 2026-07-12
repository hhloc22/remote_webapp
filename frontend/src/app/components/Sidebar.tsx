import { useState } from "react";
import { Monitor, LayoutDashboard, LogOut, User, Wifi, X, Users, KeyRound, Eye, EyeOff, Loader2 } from "lucide-react";
import { useNavigate, useLocation } from "react-router";
import axios from "axios";
import { useAppContext } from "../context/AppContext";
import { useAuth } from "../context/AuthContext";
import { apiUrl } from "../config/apiConfig";

// ── Change Password Modal (teacher only) ──────────────────────────────────────
function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [currentPw,  setCurrentPw]  = useState("");
  const [newPw,      setNewPw]      = useState("");
  const [confirmPw,  setConfirmPw]  = useState("");
  const [showCur,    setShowCur]    = useState(false);
  const [showNew,    setShowNew]    = useState(false);
  const [showCon,    setShowCon]    = useState(false);
  const [loading,    setLoading]    = useState(false);
  const [error,      setError]      = useState("");
  const [success,    setSuccess]    = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setSuccess("");

    if (!currentPw || !newPw || !confirmPw) {
      setError("Vui lòng điền đầy đủ tất cả các trường."); return;
    }
    if (newPw !== confirmPw) {
      setError("Mật khẩu mới và xác nhận không khớp."); return;
    }

    setLoading(true);
    try {
      await axios.post(apiUrl("/auth/change-password"), {
        currentPassword: currentPw,
        newPassword:     newPw,
      });
      setSuccess("Đổi mật khẩu thành công!");
      setTimeout(onClose, 1200);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Đổi mật khẩu thất bại.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const pwField = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    show: boolean,
    setShow: (v: boolean) => void,
    autoComplete: string,
  ) => (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-[#8b95a8] uppercase tracking-wider">{label}</label>
      <div className="relative">
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={e => onChange(e.target.value)}
          autoComplete={autoComplete}
          className="w-full bg-[#0f1117] border border-[#1e2130] rounded-lg px-3 py-2.5 pr-10 text-sm text-white placeholder-[#4a5568] outline-none focus:border-blue-500/60 focus:ring-1 focus:ring-blue-500/30 transition"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setShow(!show)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#4a5568] hover:text-[#8b95a8] transition-colors"
        >
          {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-[#141720] border border-[#1e2130] rounded-xl w-full max-w-sm mx-4 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1e2130]">
          <h3 className="text-white font-medium text-sm flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-400" />
            Đổi mật khẩu
          </h3>
          <button onClick={onClose} className="text-[#4a5568] hover:text-white transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4" noValidate>
          {pwField("Mật khẩu hiện tại", currentPw, setCurrentPw, showCur, setShowCur, "current-password")}
          {pwField("Mật khẩu mới",     newPw,      setNewPw,      showNew, setShowNew, "new-password")}
          {pwField("Xác nhận mật khẩu", confirmPw, setConfirmPw, showCon, setShowCon, "new-password")}

          {error   && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
          {success && <p className="text-emerald-400 text-xs bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-3 py-2">{success}</p>}

          <div className="flex gap-2 justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm text-[#8b95a8] hover:text-white hover:bg-[#1a1f2e] transition-colors"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors"
            >
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Xác nhận
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Sidebar ───────────────────────────────────────────────────────────────────
export function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { connectedSessions, activeSessionId, setActiveSession, disconnectSession } = useAppContext();
  const { user, logout, isAdmin } = useAuth();

  const [showChangePw, setShowChangePw] = useState(false);

  const isDashboard = location.pathname === "/";
  const isAccounts  = location.pathname === "/accounts";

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
    logout();
    navigate("/login");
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

        {/* Admin: Quản lý tài khoản */}
        {isAdmin && (
          <button
            onClick={() => navigate("/accounts")}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg w-full text-left transition-colors ${
              isAccounts
                ? "bg-violet-600/20 text-violet-400"
                : "text-[#8b95a8] hover:text-white hover:bg-[#1a1f2e]"
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="text-sm">Accounts</span>
          </button>
        )}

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
            <p className="text-sm text-white truncate">{user?.username ?? "—"}</p>
            <p className="text-[11px] text-[#4a5568] truncate capitalize">{user?.role}</p>
          </div>
          {/* Change Password button — teacher only */}
          {(user?.role === "teacher" || user?.role === "admin") && (
            <button
              onClick={() => setShowChangePw(true)}
              title="Đổi mật khẩu"
              className="shrink-0 p-1.5 rounded-lg text-[#4a5568] hover:text-blue-400 hover:bg-blue-500/10 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          onClick={handleSignOut}
          className="flex items-center gap-2.5 px-3 py-2 rounded-lg w-full text-left text-[#8b95a8] hover:text-red-400 hover:bg-red-500/10 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span className="text-sm">Sign Out</span>
        </button>
      </div>

      {/* Change Password Modal */}
      {showChangePw && <ChangePasswordModal onClose={() => setShowChangePw(false)} />}
    </aside>
  );
}
