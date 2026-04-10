import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Download, FolderOpen, File, CheckCircle, AlertCircle,
  ChevronRight, HardDrive, Home, RefreshCw, FileText,
  FileImage, FileCode, Archive, Film, Music, Loader2,
  Wifi, WifiOff,
} from "lucide-react";
import {
  HubConnection,
  HubConnectionBuilder,
  HttpTransportType,
  LogLevel,
} from "@microsoft/signalr";

// ─── Types ───────────────────────────────────────────────────────────────────

interface FsItem {
  name: string;
  fullPath: string;
  isDirectory: boolean;
  size: number;
  lastModified: string;
  extension: string | null;
}

interface BrowseResult {
  path: string;
  items: FsItem[];
  error?: string;
}

interface DownloadTask {
  requestId: string;
  fileName: string;
  fileSize: number;
  chunksReceived: number;
  totalChunks: number;
  chunks: string[]; // base64 strings indexed by chunkIndex
  status: "downloading" | "done" | "error";
  error?: string;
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

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString([], {
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return iso; }
}

function parseBreadcrumbs(path: string): { label: string; path: string }[] {
  const parts = path.replace(/\//g, "\\").split("\\").filter(Boolean);
  const crumbs: { label: string; path: string }[] = [];
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}\\${part}` : part;
    crumbs.push({ label: part, path: acc.endsWith("\\") ? acc : acc + "\\" });
  }
  return crumbs;
}

function FileIcon({ ext, isDir }: { ext: string | null; isDir: boolean }) {
  if (isDir) return <FolderOpen className="w-4 h-4 text-yellow-400 shrink-0" />;
  const e = (ext ?? "").toLowerCase();
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg"].includes(e))
    return <FileImage className="w-4 h-4 text-sky-400 shrink-0" />;
  if ([".mp4", ".avi", ".mov", ".mkv", ".wmv"].includes(e))
    return <Film className="w-4 h-4 text-purple-400 shrink-0" />;
  if ([".mp3", ".wav", ".flac", ".aac"].includes(e))
    return <Music className="w-4 h-4 text-pink-400 shrink-0" />;
  if ([".zip", ".rar", ".7z", ".tar", ".gz"].includes(e))
    return <Archive className="w-4 h-4 text-orange-400 shrink-0" />;
  if ([".js", ".ts", ".tsx", ".jsx", ".py", ".cs", ".java", ".cpp", ".c", ".h",
       ".css", ".html", ".json", ".xml", ".yaml", ".yml", ".sh", ".bat"].includes(e))
    return <FileCode className="w-4 h-4 text-emerald-400 shrink-0" />;
  if ([".txt", ".md", ".log", ".csv", ".pdf", ".doc", ".docx", ".xls", ".xlsx"].includes(e))
    return <FileText className="w-4 h-4 text-blue-400 shrink-0" />;
  return <File className="w-4 h-4 text-[#4a5568] shrink-0" />;
}

// ─── Chunk assembler → browser download ──────────────────────────────────────

function triggerBrowserDownload(task: DownloadTask) {
  try {
    const byteArrays: Uint8Array[] = task.chunks.map((b64) => {
      const binary = atob(b64);
      const arr = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) arr[i] = binary.charCodeAt(i);
      return arr;
    });
    const totalLen = byteArrays.reduce((s, a) => s + a.length, 0);
    const merged   = new Uint8Array(totalLen);
    let offset = 0;
    for (const a of byteArrays) { merged.set(a, offset); offset += a.length; }
    const blob = new Blob([merged]);
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url; a.download = task.fileName;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (e) { console.error("triggerBrowserDownload", e); }
}

// ─── Main Component ───────────────────────────────────────────────────────────

type DownloadFileProps = { machineName: string; machineId: string };

export function DownloadFile({ machineName, machineId }: DownloadFileProps) {
  // SignalR
  const connRef  = useRef<HubConnection | null>(null);
  const mountRef = useRef(true);
  const [hubState, setHubState] = useState<"idle" | "connecting" | "connected" | "error">("idle");

  // Browser
  const [currentPath, setCurrentPath]   = useState("C:\\");
  const [browseResult, setBrowseResult] = useState<BrowseResult | null>(null);
  const [browsing, setBrowsing]         = useState(false);
  const [browseError, setBrowseError]   = useState<string | null>(null);

  // Address bar editing
  const [pathInput, setPathInput]       = useState("C:\\");
  const [editingPath, setEditingPath]   = useState(false);

  // Downloads
  const downloadsRef = useRef<Map<string, DownloadTask>>(new Map());
  const [downloads, setDownloads]       = useState<DownloadTask[]>([]);

  // Direct path download input
  const [directPath, setDirectPath]     = useState("");

  // ── Hub connection ────────────────────────────────────────────────────
  const connectHub = useCallback(async () => {
    setHubState("connecting");
    const candidates = getHubCandidates();
    for (const url of candidates) {
      const conn = new HubConnectionBuilder()
        .withUrl(url, { transport: HttpTransportType.WebSockets, skipNegotiation: true })
        .withAutomaticReconnect()
        .configureLogging(LogLevel.Warning)
        .build();

      conn.on(
        "OnFileChunk",
        (_mid: string, requestId: string, chunkIndex: number, totalChunks: number,
         base64Data: string, fileName: string, fileSize: number) => {
          if (!mountRef.current) return;
          let task = downloadsRef.current.get(requestId);
          if (!task) {
            task = {
              requestId, fileName, fileSize,
              chunksReceived: 0, totalChunks,
              chunks: new Array(totalChunks).fill(""),
              status: "downloading",
            };
            downloadsRef.current.set(requestId, task);
          }
          task.chunks[chunkIndex] = base64Data;
          task.chunksReceived++;
          task.totalChunks = totalChunks;
          task.fileSize    = fileSize;
          if (task.chunksReceived >= totalChunks) {
            task.status = "done";
            triggerBrowserDownload(task);
          }
          setDownloads([...downloadsRef.current.values()].reverse());
        },
      );

      conn.on("OnFileChunkError", (_mid: string, requestId: string, error: string) => {
        if (!mountRef.current) return;
        const task = downloadsRef.current.get(requestId);
        if (task) { task.status = "error"; task.error = error; }
        setDownloads([...downloadsRef.current.values()].reverse());
      });

      try {
        await conn.start();
        if (!mountRef.current) { await conn.stop(); return; }
        connRef.current = conn;
        setHubState("connected");
        return;
      } catch {
        try { await conn.stop(); } catch { /* ignore */ }
      }
    }
    if (mountRef.current) setHubState("error");
  }, []);

  useEffect(() => {
    mountRef.current = true;
    connectHub();
    return () => { mountRef.current = false; connRef.current?.stop(); };
  }, [connectHub]);

  // ── Browse ────────────────────────────────────────────────────────────
  const browse = useCallback(async (path: string) => {
    setBrowsing(true);
    setBrowseError(null);
    try {
      const res = await fetch(
        `${API_BASE}/files/${encodeURIComponent(machineId)}/browse?path=${encodeURIComponent(path)}`
      );
      if (!res.ok) { setBrowseError(`HTTP ${res.status}: ${await res.text()}`); return; }
      const data: BrowseResult = await res.json();
      if (data.error) { setBrowseError(data.error); return; }
      setBrowseResult(data);
      setCurrentPath(data.path);
      setPathInput(data.path);
    } catch (e: unknown) {
      setBrowseError(e instanceof Error ? e.message : "Network error");
    } finally { setBrowsing(false); }
  }, [machineId]);

  useEffect(() => { browse("C:\\"); }, [browse]);

  // ── Download ──────────────────────────────────────────────────────────
  const startDownload = useCallback(async (filePath: string) => {
    if (!connRef.current || hubState !== "connected") return;

    const requestId =
      globalThis.crypto?.randomUUID?.() ??
      `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const task: DownloadTask = {
      requestId,
      fileName: filePath.split("\\").pop() ?? "file",
      fileSize: 0,
      chunksReceived: 0,
      totalChunks: 0,
      chunks: [],
      status: "downloading",
    };

    downloadsRef.current.set(requestId, task);
    setDownloads([...downloadsRef.current.values()].reverse());

    try {
      await connRef.current.invoke("RequestFileDownload", machineId, requestId, filePath);
    } catch (e: unknown) {
      const existing = downloadsRef.current.get(requestId);
      if (existing) {
        existing.status = "error";
        existing.error = e instanceof Error ? e.message : "Failed to request download";
        setDownloads([...downloadsRef.current.values()].reverse());
      }
    }
  }, [machineId, hubState]);

  const handleDirectDownload = useCallback(async () => {
    if (!directPath.trim()) return;
    await startDownload(directPath.trim());
    setDirectPath("");
  }, [directPath, startDownload]);

  // ── Derived ───────────────────────────────────────────────────────────
  const sortedItems = useMemo(() => {
    if (!browseResult?.items) return [];
    return [...browseResult.items].sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [browseResult]);

  const crumbs = useMemo(() => parseBreadcrumbs(currentPath), [currentPath]);

  const goParent = () => {
    const trimmed = currentPath.replace(/[\\/]+$/, "");
    const parent  = trimmed.slice(0, Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/") + 1));
    if (parent) browse(parent || "C:\\");
  };

  // ──────────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col gap-4">

      {/* ── Direct path download bar ──────────────────────────────────── */}
      <div className="flex items-center gap-2 p-4 bg-[#0f1117] border border-[#1e2130] rounded-xl">
        <Download className="w-4 h-4 text-[#4a5568] shrink-0" />
        <input
          type="text"
          placeholder={`Enter full path on ${machineName}… e.g. C:\\Users\\Admin\\file.txt`}
          value={directPath}
          onChange={(e) => setDirectPath(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleDirectDownload()}
          className="flex-1 bg-transparent text-sm text-white font-mono placeholder-[#4a5568]
                     focus:outline-none"
        />
        <button
          onClick={handleDirectDownload}
          disabled={!directPath.trim() || hubState !== "connected"}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700
                     text-white text-sm rounded-lg transition-colors
                     disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          <Download className="w-3.5 h-3.5" /> Download
        </button>
        {/* Hub badge */}
        {hubState === "connected" && (
          <span className="flex items-center gap-1 text-emerald-400 text-xs shrink-0">
            <Wifi className="w-3 h-3" /> Live
          </span>
        )}
        {hubState === "connecting" && (
          <span className="flex items-center gap-1 text-yellow-400 text-xs shrink-0">
            <Loader2 className="w-3 h-3 animate-spin" /> Connecting
          </span>
        )}
        {(hubState === "error" || hubState === "idle") && (
          <span
            className="flex items-center gap-1 text-[#4a5568] text-xs cursor-pointer shrink-0"
            onClick={connectHub}
          >
            <WifiOff className="w-3 h-3" /> Reconnect
          </span>
        )}
      </div>

      {/* ── File browser ─────────────────────────────────────────────── */}
      <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden">

        {/* Toolbar + address bar */}
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[#1e2130] bg-[#141720]">
          <button
            onClick={() => browse("C:\\")}
            title="Go to C:\"
            className="p-1.5 rounded hover:bg-[#1e2535] text-[#4a5568] hover:text-white transition-colors"
          >
            <Home className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={goParent}
            title="Go up"
            className="p-1.5 rounded hover:bg-[#1e2535] text-[#4a5568] hover:text-white transition-colors"
          >
            <HardDrive className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => browse(currentPath)}
            disabled={browsing}
            title="Refresh"
            className="p-1.5 rounded hover:bg-[#1e2535] text-[#4a5568] hover:text-white
                       transition-colors disabled:opacity-40"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${browsing ? "animate-spin" : ""}`} />
          </button>

          {/* Breadcrumb / editable path */}
          <div className="flex-1 min-w-0">
            {editingPath ? (
              <input
                autoFocus
                type="text"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                onBlur={() => setEditingPath(false)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { browse(pathInput); setEditingPath(false); }
                  if (e.key === "Escape") setEditingPath(false);
                }}
                className="w-full bg-[#0a0c10] border border-blue-500/50 rounded px-2 py-0.5
                           text-xs font-mono text-white focus:outline-none"
              />
            ) : (
              <div
                className="flex items-center gap-0.5 overflow-x-auto cursor-text"
                onClick={() => setEditingPath(true)}
              >
                {crumbs.map((c, i) => (
                  <span key={c.path} className="flex items-center gap-0.5 shrink-0">
                    {i > 0 && <ChevronRight className="w-3 h-3 text-[#2a3040]" />}
                    <button
                      onClick={(e) => { e.stopPropagation(); browse(c.path); }}
                      className="text-xs text-[#8b95a8] hover:text-white transition-colors px-1
                                 rounded hover:bg-[#1e2535] font-mono whitespace-nowrap"
                    >
                      {c.label}
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Column headers */}
        <div className="grid grid-cols-[1.5rem_1fr_7rem_11rem_5rem] items-center px-4 py-2
                        border-b border-[#1e2130] bg-[#0f1117] text-[11px] text-[#4a5568]
                        uppercase tracking-wide select-none">
          <span />
          <span>Name</span>
          <span className="text-right">Size</span>
          <span className="text-right">Modified</span>
          <span />
        </div>

        {/* Row list */}
        <div className="overflow-y-auto max-h-[22rem]">
          {browsing && (
            <div className="flex items-center justify-center py-12 gap-2 text-[#4a5568]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="text-sm">Loading…</span>
            </div>
          )}
          {!browsing && browseError && (
            <div className="flex flex-col items-center justify-center py-12 gap-2 text-red-400">
              <AlertCircle className="w-6 h-6" />
              <span className="text-sm">{browseError}</span>
            </div>
          )}
          {!browsing && !browseError && sortedItems.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 gap-2 text-[#4a5568]">
              <FolderOpen className="w-6 h-6" />
              <span className="text-sm">This folder is empty</span>
            </div>
          )}
          {!browsing && !browseError && sortedItems.map((item) => (
            <div
              key={item.fullPath}
              className="grid grid-cols-[1.5rem_1fr_7rem_11rem_5rem] items-center px-4 py-2
                         hover:bg-[#141720] transition-colors group
                         border-b border-[#1e2130]/30 cursor-default select-none"
              onDoubleClick={() => item.isDirectory && browse(item.fullPath)}
            >
              <FileIcon ext={item.extension} isDir={item.isDirectory} />

              <span className={`text-sm truncate ${item.isDirectory ? "text-white" : "text-[#c8ccd4]"}`}>
                {item.name}
              </span>

              <span className="text-xs text-[#4a5568] text-right font-mono">
                {item.isDirectory ? "—" : formatBytes(item.size)}
              </span>

              <span className="text-xs text-[#4a5568] text-right font-mono">
                {fmtDate(item.lastModified)}
              </span>

              <div className="flex justify-end">
                {item.isDirectory ? (
                  <button
                    onClick={() => browse(item.fullPath)}
                    className="flex items-center gap-1 px-2 py-1 rounded text-xs
                               bg-yellow-500/10 text-yellow-400 border border-yellow-500/20
                               hover:bg-yellow-500/20 transition-colors
                               opacity-0 group-hover:opacity-100"
                  >
                    Open
                  </button>
                ) : (
                  <button
                    onClick={() => startDownload(item.fullPath)}
                    disabled={hubState !== "connected"}
                    className="flex items-center gap-1 px-2 py-1 rounded text-xs
                               bg-blue-600/20 text-blue-400 border border-blue-500/20
                               hover:bg-blue-600/40 transition-colors
                               opacity-0 group-hover:opacity-100
                               disabled:opacity-20 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3 h-3" /> Get
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Download queue ────────────────────────────────────────────── */}
      {downloads.length > 0 && (
        <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5
                          border-b border-[#1e2130] bg-[#141720]">
            <span className="text-xs text-[#4a5568] uppercase tracking-wider">Downloads</span>
            <button
              onClick={() => {
                downloadsRef.current = new Map(
                  [...downloadsRef.current.entries()].filter(([, t]) => t.status === "downloading")
                );
                setDownloads([...downloadsRef.current.values()]);
              }}
              className="text-xs text-[#4a5568] hover:text-white transition-colors"
            >
              Clear done
            </button>
          </div>
          <div className="divide-y divide-[#1e2130]/40 max-h-52 overflow-y-auto">
            {downloads.map((task) => (
              <DownloadRow key={task.requestId} task={task} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── DownloadRow ──────────────────────────────────────────────────────────────

function DownloadRow({ task }: { task: DownloadTask }) {
  const pct = task.totalChunks > 0
    ? Math.round((task.chunksReceived / task.totalChunks) * 100)
    : (task.status === "done" ? 100 : 0);

  return (
    <div className="px-4 py-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {task.status === "downloading" && (
            <Download className="w-3.5 h-3.5 text-blue-400 animate-bounce shrink-0" />
          )}
          {task.status === "done" && (
            <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          )}
          {task.status === "error" && (
            <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
          )}
          <span className="text-sm truncate text-white">{task.fileName}</span>
          {task.fileSize > 0 && (
            <span className="text-xs text-[#4a5568] shrink-0">{formatBytes(task.fileSize)}</span>
          )}
        </div>
        <span className={`text-xs font-mono shrink-0 ${
          task.status === "done"  ? "text-emerald-400" :
          task.status === "error" ? "text-red-400" : "text-blue-400"
        }`}>
          {task.status === "error" ? "Error" : `${pct}%`}
        </span>
      </div>
      {task.status !== "error" && (
        <div className="h-1.5 bg-[#1a1f2e] rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              task.status === "done" ? "bg-emerald-500" : "bg-blue-500"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {task.status === "error" && (
        <p className="text-xs text-red-400">{task.error}</p>
      )}
    </div>
  );
}
