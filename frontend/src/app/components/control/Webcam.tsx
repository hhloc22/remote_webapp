import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { Camera, CameraOff, Download, X } from "lucide-react";
import { HubConnection, HubConnectionBuilder, HubConnectionState, HttpTransportType, LogLevel } from "@microsoft/signalr";

type WebcamProps = {
  machineName: string;
  machineId: string;
};

const HUB_URL = "http://Onlycol:5000/remotehub";
const HUB_PORT = 5000;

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
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return copy.buffer;
  }

  if (Array.isArray(data)) {
    return Uint8Array.from(data).buffer;
  }

  return new ArrayBuffer(0);
}

function hasPayload(data: unknown): boolean {
  if (typeof data === "string") return data.length > 0;
  if (data instanceof ArrayBuffer) return data.byteLength > 0;
  if (data instanceof Uint8Array) return data.byteLength > 0;
  if (Array.isArray(data)) return data.length > 0;
  return false;
}

export function Webcam({ machineName, machineId }: WebcamProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const connectionRef = useRef<HubConnection | null>(null);
  const connectingPromiseRef = useRef<Promise<HubConnection | null> | null>(null);
  const isStreamingRef = useRef(false);
  const mountedRef = useRef(true);
  const lastFrameTimeRef = useRef<number | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [isCapturingFrame, setIsCapturingFrame] = useState(false);
  const [isHubConnected, setIsHubConnected] = useState(false);
  const [isHubConnecting, setIsHubConnecting] = useState(false);
  const [hubError, setHubError] = useState<string | null>(null);
  const [connectedHubUrl, setConnectedHubUrl] = useState<string | null>(null);
  const [lastCapture, setLastCapture] = useState<string | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [capturedSize, setCapturedSize] = useState<{ width: number; height: number } | null>(null);
  const hubCandidates = useMemo(() => getHubUrlCandidates(), []);

  const connectionStatusText = useMemo(() => {
    if (isHubConnecting) return "Connecting to hub...";
    if (!isHubConnected) return "Hub disconnected";
    if (isStreaming) return "Webcam streaming";
    return "Connected";
  }, [isHubConnected, isHubConnecting, isStreaming]);

  const wireConnection = useCallback((connection: HubConnection) => {
    connection.on("OnWebcamFrame", async (frameMachineId: string, frameBytes: unknown, width: number, height: number) => {
      if (!mountedRef.current || !isStreamingRef.current || frameMachineId !== machineId) {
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
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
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
        // Ignore frame decode errors and keep waiting for next frame.
      }
    });

    connection.on("OnHdWebcamSnapshot", (frameMachineId: string, imageBytes: unknown, contentType: string) => {
      if (!mountedRef.current || frameMachineId !== machineId) {
        return;
      }

      if (!hasPayload(imageBytes)) {
        setIsCapturingFrame(false);
        return;
      }

      const blob = new Blob([toBlobBuffer(imageBytes)], { type: contentType || "image/jpeg" });
      const nextUrl = URL.createObjectURL(blob);

      setCapturedImage((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
        }
        return nextUrl;
      });

      const img = new Image();
      img.onload = () => {
        if (!mountedRef.current) return;
        setCapturedSize({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.src = nextUrl;

      setLastCapture(new Date().toLocaleTimeString());
      setIsCapturingFrame(false);
    });

    connection.onclose((error) => {
      if (!mountedRef.current) return;

      setIsHubConnected(false);
      setIsHubConnecting(false);
      setConnectedHubUrl(null);
      setIsStreaming(false);
      isStreamingRef.current = false;
      setIsCapturingFrame(false);
      setHubError(error?.message ?? "Connection closed");
    });

    connection.onreconnecting(() => {
      if (!mountedRef.current) return;
      setIsHubConnected(false);
      setIsHubConnecting(true);
    });

    connection.onreconnected(async () => {
      if (!mountedRef.current) return;
      setIsHubConnected(true);
      setIsHubConnecting(false);
      setHubError(null);

      if (isStreamingRef.current) {
        try {
          await connection.invoke("StartWebcamStream", machineId);
        } catch {
          setIsStreaming(false);
          isStreamingRef.current = false;
        }
      }
    });
  }, [machineId]);

  const connectHub = useCallback(async (): Promise<HubConnection | null> => {
    if (!mountedRef.current) return null;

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
          // Ignore connection replacement stop errors.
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
            // Ignore stop errors after failed attempts.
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
      isStreamingRef.current = false;

      const current = connectionRef.current;
      connectionRef.current = null;
      if (current) {
        void current.stop();
      }

      setCapturedImage((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev);
        }
        return null;
      });
    };
  }, [connectHub]);

  const toggleStream = async () => {
    const connection = await connectHub();
    if (!connection || connection.state !== HubConnectionState.Connected) {
      return;
    }

    if (isStreamingRef.current) {
      try {
        await connection.invoke("StopWebcamStream", machineId);
      } finally {
        isStreamingRef.current = false;
        setIsStreaming(false);
      }
      return;
    }

    try {
      await connection.invoke("StartWebcamStream", machineId);
      isStreamingRef.current = true;
      setIsStreaming(true);
    } catch {
      isStreamingRef.current = false;
      setIsStreaming(false);
    }
  };

  const capture = async () => {
    if (isCapturingFrame) {
      return;
    }

    const connection = await connectHub();
    if (!connection || connection.state !== HubConnectionState.Connected) {
      return;
    }

    setIsCapturingFrame(true);
    try {
      await connection.invoke("RequestHdWebcamSnapshot", machineId);
    } catch {
      setIsCapturingFrame(false);
    }
  };

  const download = () => {
    if (!capturedImage) return;
    const a = document.createElement("a");
    a.href = capturedImage;
    a.download = `webcam-${machineName}-${Date.now()}.jpg`;
    a.click();
  };

  const openPreview = () => {
    if (!capturedImage) return;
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
          onClick={toggleStream}
          disabled={isHubConnecting}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors ${
            isStreaming
              ? "bg-red-600 hover:bg-red-700 text-white"
              : "bg-blue-600 hover:bg-blue-700 text-white"
          }`}
        >
          {isStreaming ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
          {isHubConnecting ? "Connecting..." : isStreaming ? "Stop Camera" : "Start Camera"}
        </button>
        <button
          onClick={capture}
          disabled={isCapturingFrame || isHubConnecting}
          className="flex items-center gap-2 px-4 py-2 bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white transition-colors text-sm"
        >
          <Camera className="w-4 h-4" />
          {isCapturingFrame ? "Capturing..." : "Capture Frame"}
        </button>
        {capturedImage && (
          <button
            onClick={download}
            className="flex items-center gap-2 px-4 py-2 bg-[#1a1f2e] hover:bg-[#1e2535] border border-[#1e2130] rounded-lg text-[#8b95a8] hover:text-white transition-colors text-sm"
          >
            <Download className="w-4 h-4" />
            Download Frame
          </button>
        )}
        {isStreaming && (
          <div className="flex items-center gap-1.5 ml-auto">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-red-400 text-xs">STREAMING</span>
          </div>
        )}
      </div>

      <div className="text-xs text-[#4a5568]">
        <span className="mr-4">Status: {connectionStatusText}</span>
        {connectedHubUrl && <span className="mr-4">Hub: {connectedHubUrl}</span>}
        {isStreaming && (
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

      {/* Video Canvas */}
      <div className="bg-[#0f1117] border border-[#1e2130] rounded-xl overflow-hidden">
        {!isStreaming ? (
          <div className="flex flex-col items-center justify-center h-72 gap-3">
            <div className="w-14 h-14 rounded-xl bg-[#1a1f2e] flex items-center justify-center">
              <Camera className="w-7 h-7 text-[#4a5568]" />
            </div>
            <p className="text-[#4a5568] text-sm">Click Start Camera to begin webcam stream</p>
            <p className="text-xs text-[#2a3040]">Remote webcam feed from {machineName}</p>
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            width={1280}
            height={720}
            className="w-full"
          />
        )}
      </div>

      {/* Captured frame */}
      {capturedImage && (
        <div>
          <p className="text-sm text-[#8b95a8] mb-2">Captured Frame{lastCapture ? ` — ${lastCapture}` : ""}:</p>
          <img
            src={capturedImage}
            alt="Captured webcam frame"
            className="w-64 rounded-xl border border-[#1e2130] cursor-zoom-in"
            onClick={openPreview}
          />
        </div>
      )}

      {isPreviewOpen && capturedImage && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm">
          <div className="absolute top-4 right-4 flex items-center gap-3">
            {capturedSize && (
              <span className="text-xs text-white/80">
                Resolution: {capturedSize.width} x {capturedSize.height}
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
                src={capturedImage}
                alt="Webcam frame full resolution"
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
