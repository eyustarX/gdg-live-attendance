"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { Camera, CameraOff, AlertCircle, KeyRound } from "lucide-react";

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

export default function QrScanner({ onDetected, onSwitchToPin }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(false);

  const [cameraOn, setCameraOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [hintMsg, setHintMsg] = useState("");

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
    const scale = Math.min(1, 640 / video.videoWidth);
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
          onDetected(parsed);
          return;
        }
        setHintMsg("Detected another QR code — point your camera at the GDG attendance QR.");
      }
    }

    timerRef.current = setTimeout(scanFrame, 120);
  }, [onDetected, stopCamera]);

  async function handleStartCamera() {
    setErrorMsg("");
    setHintMsg("");

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg(
        "Camera scanner is unavailable in this browser context (HTTPS or localhost is required). Use the 6-Digit PIN tab or your phone's Camera app."
      );
      return;
    }

    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      activeRef.current = true;
      setCameraOn(true);
      setStarting(false);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      timerRef.current = setTimeout(scanFrame, 120);
    } catch {
      stopCamera();
      setErrorMsg(
        "Could not access camera. Allow camera permission or switch to the 6-Digit PIN tab."
      );
    }
  }

  return (
    <div className="space-y-3">
      {!cameraOn ? (
        <button
          type="button"
          onClick={handleStartCamera}
          disabled={starting}
          className="w-full py-3 px-4 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
        >
          <Camera className="w-4 h-4" />
          {starting ? "Opening Camera..." : "Open Camera to Scan QR"}
        </button>
      ) : (
        <div className="space-y-2">
          <div className="relative rounded-xl overflow-hidden bg-slate-950 aspect-video border-2 border-blue-500">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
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
