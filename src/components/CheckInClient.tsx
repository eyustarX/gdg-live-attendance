"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  AlertCircle,
  Loader2,
  Search,
  KeyRound,
  QrCode,
  ArrowLeft,
  UserCheck,
  RefreshCw,
} from "lucide-react";
import { GoogleBar, GoogleDots } from "./GoogleBrand";
import QrScanner, { ScannedQrToken } from "./QrScanner";

interface ActiveSession {
  weekNum: number;
  topic: string;
  isOpen: boolean;
}

interface MatchedStudent {
  fullName: string;
  studentId: string;
  groupNum: number;
}

const GROUP_BADGES: Record<number, string> = {
  1: "bg-blue-100 text-blue-800 border-blue-200",
  2: "bg-emerald-100 text-emerald-800 border-emerald-200",
  3: "bg-amber-100 text-amber-800 border-amber-200",
  4: "bg-purple-100 text-purple-800 border-purple-200",
  5: "bg-cyan-100 text-cyan-800 border-cyan-200",
};

function getOrCreateDeviceId(): string {
  const KEY = "gdg_aastu_device_id";
  let existing = window.localStorage.getItem(KEY);
  if (!existing) {
    existing =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(KEY, existing);
  }
  return existing;
}

export default function CheckInClient() {
  const searchParams = useSearchParams();
  const qWeek = Number(searchParams.get("w") || "0");
  const qSlot = Number(searchParams.get("s") || "0");
  const qSig = searchParams.get("sig") || "";

  const initialQr: ScannedQrToken | null =
    qWeek >= 1 && qWeek <= 11 && Number.isInteger(qSlot) && qSlot > 0 && qSig
      ? { weekNum: qWeek, slot: qSlot, sig: qSig }
      : null;

  const [qrToken, setQrToken] = useState<ScannedQrToken | null>(initialQr);
  const [verifyMode, setVerifyMode] = useState<"scan" | "pin">("scan");

  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);

  const [studentIdInput, setStudentIdInput] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [matched, setMatched] = useState<MatchedStudent | null>(null);
  const [lookupError, setLookupError] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [successInfo, setSuccessInfo] = useState<{
    student: MatchedStudent;
    weekNum: number;
    alreadyCheckedIn: boolean;
    checkedInAt: string;
  } | null>(null);

  useEffect(() => {
    const savedId = window.localStorage.getItem("gdg_aastu_last_sid");
    if (savedId) setStudentIdInput(savedId);

    fetch("/api/checkin/lookup")
      .then((r) => r.json())
      .then((data) => {
        if (data.activeSession) setActiveSession(data.activeSession);
      })
      .catch(() => {})
      .finally(() => setLoadingSession(false));
  }, []);

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupError("");
    setSubmitError("");
    setMatched(null);

    if (!studentIdInput.trim()) {
      setLookupError("Enter your Student ID (for example: ETS0056/18).");
      return;
    }

    setLookingUp(true);
    try {
      const res = await fetch(
        `/api/checkin/lookup?sid=${encodeURIComponent(studentIdInput.trim())}`
      );
      const data = await res.json();
      if (data.activeSession) setActiveSession(data.activeSession);

      if (data.ambiguous) {
        setLookupError("Multiple students match that short number. Enter your full Student ID.");
      } else if (!data.student) {
        setLookupError(
          "We couldn't find that Student ID. Check your ETS ID (for example: ETS0056/18) or ask a mentor in class to add you."
        );
      } else {
        setMatched(data.student);
        window.localStorage.setItem("gdg_aastu_last_sid", data.student.studentId);
      }
    } catch {
      setLookupError("Network error while looking up your Student ID.");
    } finally {
      setLookingUp(false);
    }
  }

  async function handleSubmit() {
    if (!matched) return;
    setSubmitError("");
    setSubmitting(true);

    try {
      const deviceId = getOrCreateDeviceId();
      const targetWeek = qrToken ? qrToken.weekNum : activeSession?.weekNum;

      const res = await fetch("/api/checkin/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          weekNum: targetWeek,
          slot: qrToken ? qrToken.slot : undefined,
          sig: qrToken ? qrToken.sig : undefined,
          pin: qrToken ? undefined : pinInput.trim(),
          studentIdInput: matched.studentId,
          deviceId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || "Could not complete check-in.");
        return;
      }

      setSuccessInfo({
        student: data.student,
        weekNum: data.weekNum,
        alreadyCheckedIn: Boolean(data.alreadyCheckedIn),
        checkedInAt: data.checkedInAt,
      });
    } catch {
      setSubmitError("Connection error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit = Boolean(qrToken) || pinInput.length === 6;

  return (
    <main className="flex-1 flex flex-col bg-[#F8FAFD] text-[#202124]">
      <GoogleBar />
      <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <Link href="/" className="inline-flex items-center gap-1 font-medium hover:text-[#1A73E8]">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Home
            </Link>
            <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
              <GoogleDots />
              <span>Student Check-In</span>
            </span>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <GoogleBar className="h-1" />
            <div className="bg-white border-b border-slate-100 p-5 space-y-2">
              <h1 className="text-xl font-bold text-slate-900">Mark Your Attendance</h1>
              {loadingSession ? (
                <p className="text-xs text-slate-500">Checking today&apos;s session status...</p>
              ) : activeSession ? (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E6F4EA] text-[#137333] text-xs font-semibold">
                  <span className="w-2 h-2 rounded-full bg-[#34A853]" />
                  Live Now: Week {activeSession.weekNum} · {activeSession.topic}
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FEF7E0] text-[#B06000] text-xs font-medium">
                  Check-in is currently paused — wait for your mentor to open today&apos;s session.
                </div>
              )}
            </div>

            <div className="p-5 space-y-5">
              {successInfo ? (
                <div className="rounded-xl bg-[#E6F4EA] border border-[#34A853]/30 p-5 text-center space-y-3">
                  <CheckCircle2 className="w-12 h-12 text-[#1E8E3E] mx-auto" />
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {successInfo.alreadyCheckedIn
                        ? "Already Checked In!"
                        : "Attendance Recorded!"}
                    </h2>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {successInfo.student.fullName}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {successInfo.student.studentId} · Group {successInfo.student.groupNum} · Week{" "}
                      {successInfo.weekNum}
                    </p>
                  </div>
                  <p className="text-xs font-medium text-[#137333]">
                    Your attendance for Week {successInfo.weekNum} has been recorded. You&apos;re all set!
                  </p>
                </div>
              ) : (
              <>
                {qrToken ? (
                  <div className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 text-xs text-blue-900 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        QR verified for <strong>Week {qrToken.weekNum}</strong>
                      </p>
                      <span className="text-[11px] text-blue-700">Live token captured</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setQrToken(null);
                        setSubmitError("");
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-blue-800 font-semibold hover:bg-blue-100 shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" /> Rescan / PIN
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyMode("scan");
                          setSubmitError("");
                        }}
                        className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                          verifyMode === "scan"
                            ? "bg-white text-blue-700 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        <QrCode className="w-3.5 h-3.5" /> Scan QR Code
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVerifyMode("pin");
                          setSubmitError("");
                        }}
                        className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                          verifyMode === "pin"
                            ? "bg-white text-blue-700 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        <KeyRound className="w-3.5 h-3.5" /> 6-Digit PIN
                      </button>
                    </div>

                    {verifyMode === "scan" ? (
                      <QrScanner
                        onDetected={(tok) => {
                          setQrToken(tok);
                          setSubmitError("");
                        }}
                        onSwitchToPin={() => setVerifyMode("pin")}
                      />
                    ) : (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                          <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                          6-Digit Backup PIN (shown under QR)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={pinInput}
                          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
                          placeholder="e.g. 482913"
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-base font-mono tracking-[0.2em] focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleLookup} className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      Your Student ID
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={studentIdInput}
                        onChange={(e) => {
                          setStudentIdInput(e.target.value);
                          setMatched(null);
                          setLookupError("");
                        }}
                        placeholder="e.g. ETS0056/18"
                        className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={lookingUp}
                        className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5"
                      >
                        {lookingUp ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Search className="w-4 h-4" />
                        )}
                        Find
                      </button>
                    </div>
                  </div>
                </form>

                {lookupError && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{lookupError}</span>
                  </div>
                )}

                {matched && (
                  <div className="rounded-xl border-2 border-blue-600 bg-blue-50/50 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider font-semibold text-blue-700">
                          Confirm Your Identity
                        </p>
                        <h3 className="text-base font-bold text-slate-900 mt-0.5">
                          {matched.fullName}
                        </h3>
                        <p className="text-xs font-mono text-slate-600 mt-0.5">
                          {matched.studentId}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                          GROUP_BADGES[matched.groupNum] || "bg-slate-100 text-slate-700"
                        }`}
                      >
                        Group {matched.groupNum}
                      </span>
                    </div>

                    {submitError && (
                      <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-800 flex gap-2">
                        <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                        <span>{submitError}</span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleSubmit}
                      disabled={submitting || !canSubmit}
                      className="w-full py-3 rounded-xl bg-[#1E8E3E] hover:bg-[#137333] text-white font-bold text-sm disabled:opacity-50 inline-flex items-center justify-center gap-2 shadow-sm"
                    >
                      {submitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <UserCheck className="w-4 h-4" />
                      )}
                      {canSubmit
                        ? "Confirm & Mark Present"
                        : verifyMode === "scan"
                        ? "Scan QR or Switch to 6-Digit PIN First"
                        : "Enter 6-Digit PIN to Confirm"}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      </div>
    </main>
  );
}
