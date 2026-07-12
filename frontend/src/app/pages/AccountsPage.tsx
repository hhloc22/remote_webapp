import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { UserPlus, Loader2, X } from "lucide-react";
import { apiUrl } from "../config/apiConfig";

interface TeacherAccount {
  userId: number;
  username: string;
  role: string;
  createdAt: string;
}

// ── Confirmation Dialog ────────────────────────────────────────────────────────
interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmClass: string;
  onConfirm: () => void;
  onCancel: () => void;
}

function ConfirmDialog({
  open, title, description, confirmLabel, confirmClass, onConfirm, onCancel,
}: ConfirmDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={v => !v && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <AlertDialog.Content className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-sm bg-[#141720] border border-[#1e2130] rounded-xl shadow-2xl p-6 flex flex-col gap-4 outline-none">
          <AlertDialog.Title className="text-white font-semibold text-base">
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description className="text-[#8b95a8] text-sm leading-relaxed">
            {description}
          </AlertDialog.Description>
          <div className="flex items-center justify-end gap-2 pt-1">
            <AlertDialog.Cancel asChild>
              <button className="px-4 py-2 rounded-lg text-sm text-[#8b95a8] hover:text-white hover:bg-[#1a1f2e] transition-colors">
                Hủy
              </button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <button onClick={onConfirm} className={`px-4 py-2 rounded-lg text-sm font-medium text-white transition-colors ${confirmClass}`}>
                {confirmLabel}
              </button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

// ── Add Account Modal ─────────────────────────────────────────────────────────
function AddAccountModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [username, setUsername] = useState("");
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) { setError("Vui lòng nhập tên đăng nhập."); return; }
    setLoading(true);
    setError("");
    try {
      await axios.post(apiUrl("/users"), { username: username.trim() });
      onCreated();
      onClose();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Tạo tài khoản thất bại.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-[#141720] border border-[#1e2130] rounded-xl w-full max-w-sm mx-4 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1e2130]">
          <h3 className="text-white font-medium text-sm">Thêm tài khoản Teacher</h3>
          <button onClick={onClose} className="text-[#4a5568] hover:text-white transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#8b95a8] uppercase tracking-wider">
              Tên đăng nhập
            </label>
            <input
              autoFocus
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="Nhập username..."
              className="bg-[#0f1117] border border-[#1e2130] rounded-lg px-3 py-2.5 text-sm text-white placeholder-[#4a5568] outline-none focus:border-blue-500/60 focus:ring-1 focus:ring-blue-500/30 transition"
            />
            <p className="text-[11px] text-[#4a5568]">Mật khẩu mặc định sẽ là <span className="text-[#8b95a8]">1</span></p>
          </div>
          {error && (
            <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-[#8b95a8] hover:text-white hover:bg-[#1a1f2e] transition-colors">
              Hủy
            </button>
            <button type="submit" disabled={loading} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white transition-colors">
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Tạo tài khoản
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export function AccountsPage() {
  const [accounts,    setAccounts]    = useState<TeacherAccount[]>([]);
  const [loading,     setLoading]     = useState(true);
  const [showAdd,     setShowAdd]     = useState(false);

  // Confirm dialog state
  const [resetTarget,  setResetTarget]  = useState<TeacherAccount | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TeacherAccount | null>(null);

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axios.get<TeacherAccount[]>(apiUrl("/users"));
      setAccounts(res.data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAccounts(); }, [fetchAccounts]);

  const handleReset = async () => {
    if (!resetTarget) return;
    try {
      await axios.post(apiUrl(`/users/${resetTarget.userId}/reset-password`));
      setResetTarget(null);
    } catch {
      setResetTarget(null);
    }
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    try {
      await axios.delete(apiUrl(`/users/${removeTarget.userId}`));
      setAccounts(prev => prev.filter(a => a.userId !== removeTarget.userId));
      setRemoveTarget(null);
    } catch {
      setRemoveTarget(null);
    }
  };

  return (
    <main className="flex-1 flex flex-col min-h-screen bg-[#0a0c10] p-8 overflow-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-white text-xl font-semibold">Account management</h1>
          <p className="text-[#4a5568] text-sm mt-0.5">List of teacher accounts</p>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
        >
          <UserPlus className="w-4 h-4" />
          Add a Account
        </button>
      </div>

      {/* Table */}
      <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-5 h-5 text-[#4a5568] animate-spin" />
          </div>
        ) : accounts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-[#4a5568] gap-2">
            <p className="text-sm">There are no teacher accounts yet.</p>
            <p className="text-xs">Click "Add a Account" to create a new one.</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#1e2130]">
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">No.</th>
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">Username</th>
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">Password</th>
                <th className="text-left px-5 py-3.5 text-xs uppercase tracking-wider text-[#4a5568]">Action</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((acc, idx) => (
                <tr
                  key={acc.userId}
                  className="border-b border-[#1e2130] last:border-0 hover:bg-[#141720] transition-colors"
                >
                  <td className="px-5 py-4 text-white text-sm">{idx + 1}</td>
                  <td className="px-5 py-4 text-white text-sm">{acc.username}</td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setResetTarget(acc)}
                        className="px-2.5 py-1 rounded text-xs font-medium bg-emerald-700/30 text-emerald-400 hover:bg-emerald-700/60 hover:text-emerald-300 border border-emerald-700/40 transition-colors"
                      >
                        Reset
                      </button>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 flex items-center gap-2">
                    <button
                      onClick={() => setRemoveTarget(acc)}
                      className="px-2.5 py-1 rounded text-xs font-medium bg-red-700/30 text-red-400 hover:bg-red-700/60 hover:text-red-300 border border-red-700/40 transition-colors"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add Modal */}
      {showAdd && (
        <AddAccountModal onClose={() => setShowAdd(false)} onCreated={fetchAccounts} />
      )}

      {/* Reset Confirm Dialog */}
      <ConfirmDialog
        open={!!resetTarget}
        title="Reset mật khẩu"
        description={`Bạn có chắc muốn reset mật khẩu của tài khoản "${resetTarget?.username}" về "1" không?`}
        confirmLabel="Reset"
        confirmClass="bg-emerald-700 hover:bg-emerald-800"
        onConfirm={handleReset}
        onCancel={() => setResetTarget(null)}
      />

      {/* Remove Confirm Dialog */}
      <ConfirmDialog
        open={!!removeTarget}
        title="Xóa tài khoản"
        description={`Bạn có chắc muốn xóa tài khoản "${removeTarget?.username}" không? Hành động này không thể hoàn tác.`}
        confirmLabel="Xóa"
        confirmClass="bg-red-600 hover:bg-red-700"
        onConfirm={handleRemove}
        onCancel={() => setRemoveTarget(null)}
      />
    </main>
  );
}
