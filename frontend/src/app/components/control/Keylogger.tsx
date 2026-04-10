import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Play, Square, Trash2, Clock, Monitor, Search, SlidersHorizontal,
  ChevronDown, Wifi, WifiOff, Loader2,
} from "lucide-react";
import {
  HubConnection,
  HubConnectionBuilder,
  HubConnectionState,
  HttpTransportType,
  LogLevel,
} from "@microsoft/signalr";

// ─── Types ──────────────────────────────────────────────────────────────────

interface KeyLogEntry {
  id: string;
  machineId: string;
  window: string;
  content: string;
  timestamp: string;
  endTimestamp: string;
  receivedAt: string;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const HUB_URL  = "http://Onlycol:5000/remotehub";
const API_BASE = "http://localhost:5000/api";

function getHubCandidates(): string[] {
  const urls: string[] = [HUB_URL, "http://localhost:5000/remotehub"];
  if (typeof window !== "undefined") {
    const h = window.location.hostname;
    if (h) {
      urls.push(`http://${h}:5000/remotehub`);
      urls.push(`${window.location.protocol}//${h}:5000/remotehub`);
    }
  }
  return Array.from(new Set(urls));
}

// ─── Special-key token rendering ─────────────────────────────────────────────

const SPECIAL_KEY_RE = /(\[[^\]]+\])/g;

function renderContent(content: string) {
  const parts = content.split(SPECIAL_KEY_RE);
  return parts.map((part, i) => {
    if (SPECIAL_KEY_RE.test(part)) {
      // reset lastIndex after test
      SPECIAL_KEY_RE.lastIndex = 0;
      return (
        <span
          key={i}
          className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded text-[10px] font-mono
                     bg-amber-500/15 text-amber-400 border border-amber-500/20"
        >
          {part}
        </span>
      );
    }
    SPECIAL_KEY_RE.lastIndex = 0;
    return <span key={i} className="font-mono text-sm text-emerald-300">{part}</span>;
  });
}

// ─── Component ───────────────────────────────────────────────────────────────

type KeyloggerProps = { machineName: string; machineId: string };

export function Keylogger({ machineName, machineId }: KeyloggerProps) {
  // Hub
  const connRef  = useRef<HubConnection | null>(null);
  const mountRef = useRef(true);
  const [hubState, setHubState]       = useState<"idle" | "connecting" | "connected" | "error">("idle");
  const [hubError, setHubError]       = useState<string | null>(null);

  // Keylogger running state
  const [isRunning, setIsRunning]     = useState(false);
  const runningMachineRef             = useRef<string | null>(null);
  const previousMachineRef            = useRef(machineId);

  // Log data
  const [entries, setEntries]         = useState<KeyLogEntry[]>([]);

  // Filters
  const [search, setSearch]           = useState("");
  const [filterMachine, setFilterMachine] = useState("all");
  const [sortOrder, setSortOrder]     = useState<"newest" | "oldest">("newest");
  const [showFilters, setShowFilters] = useState(false);

  // Timeline scroll container ref
  const timelineRef = useRef<HTMLDivElement>(null);

  // Unique machine IDs seen in the log
  const machineIds = useMemo(
    () => Array.from(new Set(entries.map((e) => e.machineId))),
    [entries],
  );

  // ── Filtered entries ──────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    let list = [...entries];
    if (filterMachine !== "all")
      list = list.filter((e) => e.machineId === filterMachine);
    if (search.trim())
      list = list.filter(
        (e) =>
          e.content.toLowerCase().includes(search.toLowerCase()) ||
          e.window.toLowerCase().includes(search.toLowerCase()),
      );
    list.sort((a, b) => {
      const ta = new Date(a.receivedAt).getTime();
      const tb = new Date(b.receivedAt).getTime();
      return sortOrder === "newest" ? tb - ta : ta - tb;
    });
    return list;
  }, [entries, filterMachine, search, sortOrder]);

  // ── Hub connection ─────────────────────────────────────────────────────────
  const buildConnection = useCallback(async () => {
    const candidates = getHubCandidates();
    for (const url of candidates) {
      const conn = new HubConnectionBuilder()
        .withUrl(url, {
          transport: HttpTransportType.WebSockets,
          skipNegotiation: true,
        })
        .withAutomaticReconnect()
        .configureLogging(LogLevel.Warning)
        .build();

      conn.on("OnKeyLog", (_mid: string, entry: KeyLogEntry) => {
        if (!mountRef.current) return;
        setEntries((prev) => {
          if (prev.find((e) => e.id === entry.id)) return prev;
          return [entry, ...prev].slice(0, 5000);
        });
      });

      try {
        await conn.start();
        if (!mountRef.current) { await conn.stop(); return null; }
        connRef.current = conn;
        if (mountRef.current) setHubState("connected");
        return conn;
      } catch {
        try { await conn.stop(); } catch { /* ignore */ }
        // try next candidate
      }
    }
    throw new Error("Could not connect to hub");
  }, []);

  const connectHub = useCallback(async () => {
    setHubState("connecting");
    setHubError(null);
    try {
      await buildConnection();
    } catch (err: unknown) {
      if (mountRef.current) {
        setHubState("error");
        setHubError(err instanceof Error ? err.message : "Connection failed");
      }
    }
  }, [buildConnection]);

  useEffect(() => {
    const prevMachine = previousMachineRef.current;
    if (prevMachine !== machineId) {
      // If keylogger was active on previous machine, stop it when switching target machine.
      if (runningMachineRef.current === prevMachine) {
        fetch(`${API_BASE}/keylogs/${encodeURIComponent(prevMachine)}/stop`, { method: "POST" })
          .catch(() => {});
      }

      runningMachineRef.current = null;
      setIsRunning(false);
    }
    previousMachineRef.current = machineId;

    mountRef.current = true;
    connectHub();

    // Load existing logs from REST API
    fetch(`${API_BASE}/keylogs?machineId=${encodeURIComponent(machineId)}`)
      .then((r) => r.json())
      .then((data: KeyLogEntry[]) => {
        if (mountRef.current && Array.isArray(data))
          setEntries(data.slice(0, 5000));
      })
      .catch(() => {}); // non-critical

    return () => {
      mountRef.current = false;
      connRef.current?.stop();
    };
  }, [machineId, connectHub]);

  // Keep viewport focused on newest entries when updates arrive.
  useEffect(() => {
    if (!timelineRef.current) return;

    if (sortOrder === "newest") {
      timelineRef.current.scrollTop = 0;
      return;
    }

    timelineRef.current.scrollTop = timelineRef.current.scrollHeight;
  }, [entries.length, sortOrder]);

  // ── Start / Stop keylogger ─────────────────────────────────────────────────
  const handleStart = useCallback(async () => {
    try {
      await fetch(`${API_BASE}/keylogs/${encodeURIComponent(machineId)}/start`, { method: "POST" });
      runningMachineRef.current = machineId;
      setIsRunning(true);
    } catch {
      runningMachineRef.current = machineId;
      setIsRunning(true); // optimistic
    }
  }, [machineId]);

  const handleStop = useCallback(async () => {
    try {
      await fetch(`${API_BASE}/keylogs/${encodeURIComponent(machineId)}/stop`, { method: "POST" });
      runningMachineRef.current = null;
      setIsRunning(false);
    } catch {
      runningMachineRef.current = null;
      setIsRunning(false);
    }
  }, [machineId]);

  const handleClear = useCallback(() => setEntries([]), []);

  // ── Hub status badge ──────────────────────────────────────────────────────
  const hubBadge = () => {
    if (hubState === "connected")
      return (
        <span className="flex items-center gap-1.5 text-emerald-400 text-xs">
          <Wifi className="w-3.5 h-3.5" /> Live
        </span>
      );
    if (hubState === "connecting")
      return (
        <span className="flex items-center gap-1.5 text-yellow-400 text-xs">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Connecting
        </span>
      );
    return (
      <span className="flex items-center gap-1.5 text-[#4a5568] text-xs cursor-pointer" onClick={connectHub}>
        <WifiOff className="w-3.5 h-3.5" /> Reconnect
      </span>
    );
  };

  // ── Window color hash ───────────────────────────────────────────────────
  const windowColor = (name: string) => {
    const colors = [
      "text-blue-400 bg-blue-500/10 border-blue-500/20",
      "text-purple-400 bg-purple-500/10 border-purple-500/20",
      "text-pink-400 bg-pink-500/10 border-pink-500/20",
      "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
      "text-orange-400 bg-orange-500/10 border-orange-500/20",
      "text-teal-400 bg-teal-500/10 border-teal-500/20",
    ];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return colors[h % colors.length];
  };

  // ──────────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-4">
      {/* ── Toolbar ──────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* Start / Stop */}
        <button
          onClick={isRunning ? handleStop : handleStart}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            isRunning
              ? "bg-red-600/20 text-red-400 border border-red-500/30 hover:bg-red-600/30"
              : "bg-emerald-600 hover:bg-emerald-700 text-white"
          }`}
        >
          {isRunning ? <><Square className="w-4 h-4" /> Stop Keylogger</> : <><Play className="w-4 h-4" /> Start Keylogger</>}
        </button>

        {/* Clear */}
        <button
          onClick={handleClear}
          className="flex items-center gap-2 px-4 py-2 bg-[#1a1f2e] hover:bg-[#1e2535]
                     border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white
                     transition-colors text-sm"
        >
          <Trash2 className="w-4 h-4" /> Clear
        </button>

        {/* Filter toggle */}
        <button
          onClick={() => setShowFilters((v) => !v)}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors
            border ${showFilters
              ? "bg-blue-600/20 text-blue-400 border-blue-500/30"
              : "bg-[#1a1f2e] hover:bg-[#1e2535] border-[#1e2130] text-[#8b95a8] hover:text-white"
            }`}
        >
          <SlidersHorizontal className="w-4 h-4" /> Filters
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showFilters ? "rotate-180" : ""}`} />
        </button>

        {/* Hub status */}
        <div className="ml-auto flex items-center gap-3">
          {isRunning && (
            <span className="flex items-center gap-1.5 text-red-400 text-xs">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              Recording — {machineName}
            </span>
          )}
          {hubBadge()}
        </div>
      </div>

      {/* ── Hub error ────────────────────────────────────────────────────── */}
      {hubError && (
        <div className="px-4 py-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
          Hub error: {hubError}
        </div>
      )}

      {/* ── Filters panel ────────────────────────────────────────────────── */}
      {showFilters && (
        <div className="flex flex-wrap gap-3 p-4 bg-[#0f1117] border border-[#1e2130] rounded-xl">
          {/* Search */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#4a5568]" />
            <input
              type="text"
              placeholder="Search content or window…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-[#141720] border border-[#1e2130] rounded-lg
                         text-sm text-white placeholder-[#4a5568] focus:outline-none
                         focus:border-blue-500/50"
            />
          </div>

          {/* Machine filter */}
          <div className="relative">
            <Monitor className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#4a5568]" />
            <select
              value={filterMachine}
              onChange={(e) => setFilterMachine(e.target.value)}
              className="pl-9 pr-8 py-2 bg-[#141720] border border-[#1e2130] rounded-lg
                         text-sm text-white focus:outline-none focus:border-blue-500/50
                         appearance-none"
            >
              <option value="all">All Machines</option>
              {machineIds.map((id) => (
                <option key={id} value={id}>{id}</option>
              ))}
            </select>
          </div>

          {/* Sort order */}
          <div className="relative">
            <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#4a5568]" />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as "newest" | "oldest")}
              className="pl-9 pr-8 py-2 bg-[#141720] border border-[#1e2130] rounded-lg
                         text-sm text-white focus:outline-none focus:border-blue-500/50
                         appearance-none"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
            </select>
          </div>

          {/* Entry count */}
          <div className="flex items-center px-3 py-2 bg-[#141720] border border-[#1e2130] rounded-lg text-sm text-[#4a5568]">
            {filtered.length} / {entries.length} entries
          </div>
        </div>
      )}

      {/* ── Timeline ─────────────────────────────────────────────────────── */}
      <div ref={timelineRef} className="flex flex-col gap-3 h-[32rem] overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-[#4a5568]">
            <div className="w-14 h-14 rounded-2xl bg-[#141720] border border-[#1e2130] flex items-center justify-center">
              <Monitor className="w-7 h-7" />
            </div>
            <p className="text-sm">
              {entries.length === 0
                ? isRunning
                  ? "Waiting for keystrokes…"
                  : "Start the keylogger to capture keystrokes."
                : "No entries match the current filters."}
            </p>
          </div>
        ) : (
          filtered.map((entry) => (
            <KeyLogCard key={entry.id} entry={entry} windowColor={windowColor} />
          ))
        )}
      </div>
    </div>
  );
}

// ─── KeyLogCard ───────────────────────────────────────────────────────────────

function KeyLogCard({
  entry,
  windowColor,
}: {
  entry: KeyLogEntry;
  windowColor: (name: string) => string;
}) {
  const colorClass = windowColor(entry.window || "Unknown");

  const fmtTime = (ts: string) => {
    try {
      return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } catch {
      return ts;
    }
  };

  return (
    <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden min-h-[7.25rem]
                    hover:border-[#2a3040] transition-colors group">
      {/* Header — Window/app name */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1e2130]
                      bg-[#141720]">
        <div className="flex items-center gap-2 min-w-0">
          <Monitor className="w-3.5 h-3.5 text-[#4a5568] shrink-0" />
          <span className={`text-xs font-medium px-2 py-0.5 rounded border truncate max-w-[400px] ${colorClass}`}>
            {entry.window || "Unknown Window"}
          </span>
        </div>
        <span className="text-[10px] text-[#4a5568] font-mono shrink-0 ml-3">
          {entry.machineId}
        </span>
      </div>

      {/* Body — keystroke content */}
      <div className="px-4 py-3 text-sm leading-relaxed break-all max-h-20 overflow-y-auto">
        {renderContent(entry.content)}
      </div>

      {/* Footer — timestamps */}
      <div className="flex items-center gap-3 px-4 py-2 border-t border-[#1e2130] bg-[#0a0c10]">
        <Clock className="w-3 h-3 text-[#4a5568] shrink-0" />
        <span className="text-[11px] text-[#4a5568] font-mono">
          {fmtTime(entry.timestamp)}
          {entry.endTimestamp && entry.endTimestamp !== entry.timestamp && (
            <> &rarr; {fmtTime(entry.endTimestamp)}</>
          )}
        </span>
      </div>
    </div>
  );
}
