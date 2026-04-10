import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Camera, Download, Monitor, X } from "lucide-react";
import { HubConnection, HubConnectionBuilder, HubConnectionState, HttpTransportType, LogLevel } from "@microsoft/signalr";

type ScreenshotProps = {
  machineName: string;
  machineId: string;
};

const HUB_URL = "http://Onlycol:5000/remotehub";
const HUB_PORT = 5000;
const LIVE_RENDER_MAX_WIDTH = 1920;

function getHubUrlCandidates() {
  const urls: string[] = [HUB_URL, `http://localhost:${HUB_PORT}/remotehub`];

  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host) {
      urls.push(`http://${host}:${HUB_PORT}/remotehub`);
      urls.push(`${window.location.protocol}//${host}:${HUB_PORT}/remotehub`);
    }
  }

  return Array.from(new Set(urls));
}

function toBlobBuffer(data: unknown): ArrayBuffer {
  if (typeof data === "string") {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  if (data instanceof ArrayBuffer) {
    return data.slice(0);
  }

  if (data instanceof Uint8Array) {
    const source = data;
    const copy = new Uint8Array(source.byteLength);
    copy.set(source);
    return copy.buffer;
  }

  if (Array.isArray(data)) {
    return Uint8Array.from(data).buffer;
  }

  return new ArrayBuffer(0);
}

function hasPayload(data: unknown): boolean {
  if (typeof data === "string") {
    return data.length > 0;
  }

  if (data instanceof ArrayBuffer) {
    return data.byteLength > 0;
  }

  if (data instanceof Uint8Array) {
    return data.byteLength > 0;
  }

  if (Array.isArray(data)) {
    return data.length > 0;
  }

  return false;
}

export function Screenshot({ machineName, machineId }: ScreenshotProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const connectionRef = useRef<HubConnection | null>(null);
  const connectingPromiseRef = useRef<Promise<HubConnection | null> | null>(null);
  const isLiveRef = useRef(false);
  const mountedRef = useRef(true);
  const lastFrameTimeRef = useRef<number | null>(null);

  const [screenshotUrl, setScreenshotUrl] = useState<string | null>(null);
  const [isLive, setIsLive] = useState(false);
  const [isTakingScreenshot, setIsTakingScreenshot] = useState(false);
  const [isHubConnected, setIsHubConnected] = useState(false);
  const [isHubConnecting, setIsHubConnecting] = useState(false);
  const [hubError, setHubError] = useState<string | null>(null);
  const [connectedHubUrl, setConnectedHubUrl] = useState<string | null>(null);
  const [lastCapture, setLastCapture] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [screenshotSize, setScreenshotSize] = useState<{ width: number; height: number } | null>(null);
  const hubCandidates = useMemo(() => getHubUrlCandidates(), []);

  const connectionStatusText = useMemo(() => {
    if (isHubConnecting) {
      return "Connecting to hub...";
    }

    if (!isHubConnected) {
      return "Hub disconnected";
    }

    if (isLive) {
      return "Live streaming";
    }

    return "Connected";
  }, [isHubConnected, isHubConnecting, isLive]);

  const wireConnection = useCallback((connection: HubConnection) => {
    connection.on("OnLiveFrame", async (frameMachineId: string, frameBytes: unknown, width: number, height: number) => {
      if (!mountedRef.current || !isLiveRef.current || frameMachineId !== machineId) {
        return;
      }

      if (!hasPayload(frameBytes)) {
        return;
      }

      try {
        const frameBlob = new Blob([toBlobBuffer(frameBytes)], { type: "image/jpeg" });
        const bitmap = await createImageBitmap(frameBlob);
        const canvas = canvasRef.current;
        if (!canvas) {
          bitmap.close();
          return;
        }

        if (width > 0 && height > 0) {
          const scale = Math.min(1, LIVE_RENDER_MAX_WIDTH / width);
          const targetWidth = Math.max(1, Math.round(width * scale));
          const targetHeight = Math.max(1, Math.round(height * scale));

          if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
            canvas.width = targetWidth;
            canvas.height = targetHeight;
          }
        }

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          bitmap.close();
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        lastFrameTimeRef.current = Date.now();
      } catch {
        // Ignore bad frames and continue rendering next frames.
      }
    });

    connection.on("OnHdScreenshot", (frameMachineId: string, imageBytes: unknown, contentType: string) => {
      if (!mountedRef.current || frameMachineId !== machineId) {
        return;
      }

      if (!hasPayload(imageBytes)) {
        setIsTakingScreenshot(false);
        return;
      }

      const blob = new Blob([toBlobBuffer(imageBytes)], { type: contentType || "image/png" });
      const nextUrl = URL.createObjectURL(blob);

      setScreenshotUrl((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
        }
        return nextUrl;
      });

      const img = new Image();
      img.onload = () => {
        if (!mountedRef.current) return;
        setScreenshotSize({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.src = nextUrl;

      setLastCapture(new Date().toLocaleTimeString());
      setIsTakingScreenshot(false);
    });

    connection.onclose((error) => {
      if (!mountedRef.current) {
        return;
      }
      setIsHubConnected(false);
      setIsHubConnecting(false);
      setConnectedHubUrl(null);
      setIsLive(false);
      isLiveRef.current = false;
      setIsTakingScreenshot(false);
      setHubError(error?.message ?? "Connection closed");
    });

    connection.onreconnecting(() => {
      if (!mountedRef.current) {
        return;
      }
      setIsHubConnected(false);
      setIsHubConnecting(true);
    });

    connection.onreconnected(async () => {
      if (!mountedRef.current) {
        return;
      }

      setIsHubConnected(true);
      setIsHubConnecting(false);
      setHubError(null);

      if (isLiveRef.current) {
        try {
          await connection.invoke("StartLiveView", machineId);
        } catch {
          setIsLive(false);
          isLiveRef.current = false;
        }
      }
    });
  }, [machineId]);

  const connectHub = useCallback(async (): Promise<HubConnection | null> => {
    if (!mountedRef.current) {
      return null;
    }

    const current = connectionRef.current;
    if (current && current.state === HubConnectionState.Connected) {
      return current;
    }

    if (connectingPromiseRef.current) {
      return connectingPromiseRef.current;
    }

    const connectTask = (async () => {
      setIsHubConnecting(true);
      setHubError(null);

      const existing = connectionRef.current;
      if (existing) {
        try {
          await existing.stop();
        } catch {
          // Ignore errors while replacing connection instance.
        }
        connectionRef.current = null;
      }

      let lastError = "Unable to connect to SignalR hub";

      for (const url of hubCandidates) {
        const next = new HubConnectionBuilder()
          .withUrl(url, {
            transport: HttpTransportType.WebSockets,
            skipNegotiation: true,
          })
          .withAutomaticReconnect()
          .configureLogging(LogLevel.Warning)
          .build();

        wireConnection(next);

        try {
          await next.start();

          if (!mountedRef.current) {
            await next.stop();
            return null;
          }

          connectionRef.current = next;
          setIsHubConnected(true);
          setIsHubConnecting(false);
          setConnectedHubUrl(url);
          setHubError(null);
          return next;
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
          try {
            await next.stop();
          } catch {
            // Ignore stop errors after failed connect attempts.
          }
        }
      }

      if (mountedRef.current) {
        setIsHubConnected(false);
        setIsHubConnecting(false);
        setConnectedHubUrl(null);
        setHubError(lastError);
      }

      return null;
    })();

    connectingPromiseRef.current = connectTask;
    try {
      return await connectTask;
    } finally {
      if (connectingPromiseRef.current === connectTask) {
        connectingPromiseRef.current = null;
      }
    }
  }, [hubCandidates, wireConnection]);

  useEffect(() => {
    mountedRef.current = true;

    void connectHub();

    return () => {
      mountedRef.current = false;
      isLiveRef.current = false;

      const current = connectionRef.current;
      connectionRef.current = null;
      if (current) {
        void current.stop();
      }

      setScreenshotUrl((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
        }
        return null;
      });
    };
  }, [connectHub]);

  const toggleLive = async () => {
    const connection = await connectHub();
    if (!connection || connection.state !== HubConnectionState.Connected) {
      return;
    }

    if (isLiveRef.current) {
      try {
        await connection.invoke("StopLiveView", machineId);
      } finally {
        isLiveRef.current = false;
        setIsLive(false);
      }
      return;
    }

    try {
      await connection.invoke("StartLiveView", machineId);
      isLiveRef.current = true;
      setIsLive(true);
    } catch {
      isLiveRef.current = false;
      setIsLive(false);
    }
  };

  const takeScreenshot = async () => {
    if (isTakingScreenshot) {
      return;
    }

    const connection = await connectHub();
    if (!connection || connection.state !== HubConnectionState.Connected) {
      return;
    }

    setIsTakingScreenshot(true);

    try {
      await connection.invoke("RequestHdScreenshot", machineId);
    } catch {
      setIsTakingScreenshot(false);
    }
  };

  const downloadScreenshot = () => {
    if (!screenshotUrl) return;
    const a = document.createElement("a");
    a.href = screenshotUrl;
    a.download = `screenshot-${machineName}-${Date.now()}.png`;
    a.click();
  };

  const openPreview = () => {
    if (!screenshotUrl) return;
    setIsPreviewOpen(true);
  };

  const closePreview = () => {
    setIsPreviewOpen(false);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Controls */}
      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={toggleLive}
          disabled={isHubConnecting}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors ${
            isLive
              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
              : "bg-blue-600 hover:bg-blue-700 text-white"
          }`}
        >
          <Monitor className="w-4 h-4" />
          {isHubConnecting ? "Connecting..." : isLive ? "Stop Live View" : "Start Live View"}
        </button>
        <button
          onClick={takeScreenshot}
          disabled={isTakingScreenshot || isHubConnecting}
          className="flex items-center gap-2 px-4 py-2 bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white transition-colors text-sm"
        >
          <Camera className="w-4 h-4" />
          {isTakingScreenshot ? "Capturing..." : "Take Screenshot"}
        </button>
        {screenshotUrl && (
          <button
            onClick={downloadScreenshot}
            className="flex items-center gap-2 px-4 py-2 bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white transition-colors text-sm"
          >
            <Download className="w-4 h-4" />
            Download
          </button>
        )}
        {isLive && (
          <div className="flex items-center gap-1.5 ml-auto">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-red-400 text-xs">LIVE - {machineName}</span>
          </div>
        )}
        {!isLive && lastCapture && <span className="text-xs text-[#4a5568] ml-auto">Last capture: {lastCapture}</span>}
      </div>

      <div className="text-xs text-[#4a5568]">
        <span className="mr-4">Status: {connectionStatusText}</span>
        {connectedHubUrl && <span className="mr-4">Hub: {connectedHubUrl}</span>}
        {isLive && (
          <span>
            Last frame: {lastFrameTimeRef.current ? new Date(lastFrameTimeRef.current).toLocaleTimeString() : "waiting..."}
          </span>
        )}
      </div>

      {hubError && !isHubConnected && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          Hub error: {hubError}
        </div>
      )}

      {/* Canvas (always in DOM for capture) */}
      <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden">
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          className="w-full"
          style={{ display: isLive ? "block" : "none" }}
        />
        {!isLive && !screenshotUrl && (
          <div className="flex flex-col items-center justify-center h-72 gap-3">
            <div className="w-14 h-14 rounded-xl bg-[#1a1f2e] flex items-center justify-center">
              <Monitor className="w-7 h-7 text-[#4a5568]" />
            </div>
            <p className="text-[#4a5568] text-sm">Start live view or take a screenshot</p>
          </div>
        )}
        {!isLive && screenshotUrl && (
          <img
            src={screenshotUrl}
            alt="Screenshot"
            className="w-full cursor-zoom-in"
            onClick={openPreview}
          />
        )}
      </div>

      {/* Last screenshot preview when live */}
      {isLive && screenshotUrl && (
        <div>
          <p className="text-sm text-[#8b95a8] mb-2">Last Screenshot — {lastCapture}:</p>
          <img
            src={screenshotUrl}
            alt="Screenshot"
            className="w-64 rounded-xl border border-[#1e2130] cursor-zoom-in"
            onClick={openPreview}
          />
        </div>
      )}

      {isPreviewOpen && screenshotUrl && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm">
          <div className="absolute top-4 right-4 flex items-center gap-3">
            {screenshotSize && (
              <span className="text-xs text-white/80">
                Resolution: {screenshotSize.width} x {screenshotSize.height}
              </span>
            )}
            <button
              onClick={closePreview}
              className="h-9 w-9 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              aria-label="Close preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="h-full w-full overflow-auto p-6" onClick={closePreview}>
            <div className="min-h-full min-w-full flex items-start justify-start">
              <img
                src={screenshotUrl}
                alt="Screenshot full resolution"
                className="max-w-none h-auto"
                onClick={(event) => event.stopPropagation()}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
