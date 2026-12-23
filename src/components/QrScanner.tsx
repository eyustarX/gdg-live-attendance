"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff, AlertCircle, KeyRound, Upload } from "lucide-react";

export interface ScannedQrToken {
  weekNum: number;
  slot: number;
  sig: string;
}

/**
 * Parse a scanned QR payload (full URL, relative /checkin?... path, or bare query string)
 * and extract { weekNum, slot, sig } when valid.
 */
export function parseAttendanceQr(raw: string): ScannedQrToken | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let query = "";
  try {
    if (trimmed.includes("://")) {
      query = new URL(trimmed).search;
    } else if (trimmed.includes("?")) {
      query = trimmed.slice(trimmed.indexOf("?"));
    } else if (trimmed.includes("w=") && trimmed.includes("sig=")) {
      query = trimmed;
    }
  } catch {
    return null;
  }

  if (!query) return null;
  const params = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  const weekNum = Number(params.get("w") || "0");
  const slot = Number(params.get("s") || "0");
  const sig = (params.get("sig") || "").trim();

  if (
    !Number.isInteger(weekNum) ||
    weekNum < 1 ||
    weekNum > 11 ||
    !Number.isInteger(slot) ||
    slot <= 0 ||
    !sig
  ) {
    return null;
  }

  return { weekNum, slot, sig };
}

interface QrScannerProps {
  onDetected: (token: ScannedQrToken) => void;
  onSwitchToPin: () => void;
}

function formatCameraError(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow Camera in your browser site settings (lock icon in the address bar) and try again, or use Scan Photo / 6-Digit PIN below.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device. Open this page on your phone, scan from a photo, or use the 6-Digit PIN tab.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera is already in use by another app or tab. Close the other camera app and try again, or use the 6-Digit PIN tab.";
  }
  return `Could not start camera${name ? ` (${name})` : ""}. Try Scan Photo below or switch to the 6-Digit PIN tab.`;
}

async function acquireCameraStream(): Promise<MediaStream> {
  const candidates: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    },
    { video: { facingMode: "environment" }, audio: false },
    { video: true, audio: false },
  ];

  let lastErr: unknown;
  for (const constraints of candidates) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      const name = err instanceof Error ? err.name : "";
      if (
        name === "NotAllowedError" ||
        name === "PermissionDeniedError" ||
        name === "NotFoundError" ||
        name === "DevicesNotFoundError" ||
        name === "SecurityError"
      ) {
        throw err;
      }
    }
  }
  throw lastErr;
}

export default function QrScanner({ onDetected, onSwitchToPin }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(false);
  const onDetectedRef = useRef(onDetected);

  const [cameraOn, setCameraOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [hintMsg, setHintMsg] = useState("");

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const stopCamera = useCallback(() => {
    activeRef.current = false;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
    setStarting(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const scanFrame = useCallback(() => {
    if (!activeRef.current) return;
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      timerRef.current = setTimeout(scanFrame, 120);
      return;
    }

    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }
    const canvas = canvasRef.current;
    const scale = Math.min(1, 800 / video.videoWidth);
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(video, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const code = jsQR(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
      if (code?.data) {
        const parsed = parseAttendanceQr(code.data);
        if (parsed) {
          stopCamera();
          onDetectedRef.current(parsed);
          return;
        }
        setHintMsg("Detected another QR code — point your camera at the GDG attendance QR.");
      }
    }

    timerRef.current = setTimeout(scanFrame, 120);
  }, [stopCamera]);

  // Attach MediaStream only after <video> mounts when cameraOn flips true.
  useEffect(() => {
    if (!cameraOn) return;
    const stream = streamRef.current;
    const video = videoRef.current;
    if (!stream || !video) return;

    let cancelled = false;
    video.setAttribute("playsinline", "true");
    video.muted = true;
    video.srcObject = stream;

    const startLoop = () => {
      if (!cancelled && activeRef.current) {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(scanFrame, 120);
      }
    };

    video
      .play()
      .then(startLoop)
      .catch(() => {
        if (!cancelled) startLoop();
      });

    return () => {
      cancelled = true;
    };
  }, [cameraOn, scanFrame]);

  async function handleStartCamera() {
    setErrorMsg("");
    setHintMsg("");

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(
        "Live camera scanner is unavailable in this browser context (HTTPS or localhost is required). Use Scan Photo, your phone's Camera app, or the 6-Digit PIN tab."
      );
      return;
    }

    setStarting(true);
    try {
      const stream = await acquireCameraStream();
      streamRef.current = stream;
      activeRef.current = true;
      setCameraOn(true);
      setStarting(false);
    } catch (err) {
      stopCamera();
      setErrorMsg(formatCameraError(err));
    }
  }

  async function handleImageScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setErrorMsg("");
    setHintMsg("");
    const objUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Image load failed"));
        img.src = objUrl;
      });

      const canvas = canvasRef.current || document.createElement("canvas");
      canvasRef.current = canvas;
      const scale = Math.min(1, 1200 / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.width = w;
      canvas.height = h;

      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const code = jsQR(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
      if (!code?.data) {
        setHintMsg("No QR code found in that photo. Move closer or use the 6-Digit PIN tab.");
        return;
      }
      const parsed = parseAttendanceQr(code.data);
      if (!parsed) {
        setHintMsg("That QR code is not the GDG attendance QR. Try again or use the 6-Digit PIN tab.");
        return;
      }
      stopCamera();
      onDetectedRef.current(parsed);
    } catch {
      setErrorMsg("Could not read QR from photo. Try another photo or switch to the 6-Digit PIN tab.");
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  return (
    <div className="space-y-3">
      {!cameraOn ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={handleStartCamera}
            disabled={starting}
            className="w-full py-3 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
          >
            <Camera className="w-4 h-4" />
            {starting ? "Opening Camera..." : "Open Camera to Scan QR"}
          </button>
          <label className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Or Take / Upload a QR Photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleImageScan}
              className="hidden"
            />
          </label>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video border-2 border-blue-500">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              onLoadedMetadata={() => {
                videoRef.current?.play().catch(() => {});
              }}
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-40 h-40 rounded-xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(15,23,42,0.38)]" />
            </div>
            <span className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-950/80 text-[11px] text-white font-medium">
              Point camera at the projector QR code
            </span>
          </div>

          <button
            type="button"
            onClick={stopCamera}
            className="w-full py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <CameraOff className="w-3.5 h-3.5" /> Close Camera
          </button>
        </div>
      )}

      {hintMsg && (
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
          {hintMsg}
        </p>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-2">
          <div className="flex gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={onSwitchToPin}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold text-xs hover:bg-slate-800"
          >
            <KeyRound className="w-3.5 h-3.5" /> Use 6-Digit PIN Instead
          </button>
        </div>
      )}
    </div>
  );
}
