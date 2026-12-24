"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { createClient } from "@supabase/supabase-js";
import { GoogleBar, GoogleDots } from "./GoogleBrand";
import {
  QrCode,
  Play,
  Square,
  UserPlus,
  RefreshCw,
  Maximize2,
  Minimize2,
  LogOut,
  Search,
  Check,
  X,
  FileSpreadsheet,
  ArrowLeft,
  Lock,
} from "lucide-react";

interface SessionRec {
  weekNum: number;
  topic: string;
  isOpen: boolean;
}

interface StudentRow {
  id: string;
  fullName: string;
  studentId: string;
  studentIdNorm: string;
  groupNum: number;
  telegram?: string | null;
  phone?: string | null;
  isWalkin?: boolean;
  present: boolean;
  checkedInAt?: string | null;
  source?: string | null;
  syncedToSheet?: boolean;
}

interface QrPayload {
  weekNum: number;
  slot: number;
  sig: string;
  pin: string;
  remainingMs: number;
  slotSeconds: number;
  checkInQuery: string;
}

interface MentorState {
  mode: "supabase" | "local-demo";
  sheetsConfigured: boolean;
  realtimeEnabled: boolean;
  sessions: SessionRec[];
  activeWeek: number;
  students: StudentRow[];
  recentCheckins: Array<{
    studentIdFk: string;
    fullName: string;
    studentId: string;
    groupNum: number;
    checkedInAt: string;
    source: string;
  }>;
  unsyncedCount: number;
  qr: QrPayload;
}

const GROUP_STYLES: Record<number, { card: string; badge: string }> = {
  1: { card: "border-blue-500 bg-blue-50/70", badge: "bg-blue-100 text-blue-800" },
  2: { card: "border-emerald-500 bg-emerald-50/70", badge: "bg-emerald-100 text-emerald-800" },
  3: { card: "border-amber-500 bg-amber-50/70", badge: "bg-amber-100 text-amber-800" },
  4: { card: "border-purple-500 bg-purple-50/70", badge: "bg-purple-100 text-purple-800" },
  5: { card: "border-cyan-600 bg-cyan-50/70", badge: "bg-cyan-100 text-cyan-800" },
};

export default function MentorClient() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [loginError, setLoginError] = useState("");

  const [weekNum, setWeekNum] = useState(2);
  const [state, setState] = useState<MentorState | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [projectorMode, setProjectorMode] = useState(false);

  const [groupFilter, setGroupFilter] = useState<number | "all">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "present" | "absent">("all");
  const [search, setSearch] = useState("");
  const [bannerMsg, setBannerMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [autoSync, setAutoSync] = useState(true);
  const [togglingSession, setTogglingSession] = useState(false);

  // Add Unlisted Student Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newStudentId, setNewStudentId] = useState("");
  const [newGroupNum, setNewGroupNum] = useState(1);
  const [newTelegram, setNewTelegram] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newMarkPresent, setNewMarkPresent] = useState(true);
  const [addingStudent, setAddingStudent] = useState(false);

  const lastSlotRef = useRef<number>(0);
  const unsyncedCountRef = useRef<number>(0);
  const syncingRef = useRef<boolean>(false);

  useEffect(() => {
    unsyncedCountRef.current = state?.unsyncedCount ?? 0;
  }, [state?.unsyncedCount]);

  const loadState = useCallback(
    async (targetWeek = weekNum) => {
      try {
        const res = await fetch(`/api/mentor/state?week=${targetWeek}`, {
          cache: "no-store",
        });
        if (res.status === 401) {
          setAuthenticated(false);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as MentorState;
        setState(data);
        setSecondsLeft(Math.max(1, Math.ceil(data.qr.remainingMs / 1000)));
        lastSlotRef.current = data.qr.slot;
      } catch {
        // Retry on next interval
      }
    },
    [weekNum]
  );

  useEffect(() => {
    fetch("/api/mentor/login")
      .then((r) => r.json())
      .then((d) => {
        setAuthenticated(Boolean(d.authenticated));
      })
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    loadState(weekNum);
  }, [authenticated, weekNum, loadState]);

  // Render QR code whenever rotating checkInQuery changes
  useEffect(() => {
    if (!state?.qr?.checkInQuery) return;
    const origin = window.location.origin;
    const fullUrl = `${origin}/checkin?${state.qr.checkInQuery}`;
    QRCode.toDataURL(fullUrl, {
      width: 360,
      margin: 2,
      color: { dark: "#0F172A", light: "#FFFFFF" },
    }).then(setQrDataUrl);
  }, [state?.qr?.checkInQuery]);

  // Countdown + auto-refresh QR slot every 20s and poll state every 4s while live
  useEffect(() => {
    if (!authenticated) return;
    const tick = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          loadState(weekNum);
          return 20;
        }
        return prev - 1;
      });
    }, 1000);

    const poll = setInterval(() => {
      loadState(weekNum);
    }, 4000);

    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [authenticated, weekNum, loadState]);

  // Optional Supabase Realtime Broadcast subscription for instant live updates
  useEffect(() => {
    if (!authenticated || !state?.realtimeEnabled) return;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return;

    const client = createClient(url, anon);
    const channel = client
      .channel("mentor-live")
      .on("broadcast", { event: "attendance_updated" }, () => {
        loadState(weekNum);
      })
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [authenticated, state?.realtimeEnabled, weekNum, loadState]);

  // Batched 15s automatic Google Sheet sync while enabled (uses refs so live check-ins never reset the timer)
  useEffect(() => {
    if (!authenticated || !autoSync || !state?.sheetsConfigured) return;
    const timer = setInterval(async () => {
      if (unsyncedCountRef.current <= 0 || syncingRef.current) return;
      syncingRef.current = true;
      setSyncing(true);
      try {
        await fetch("/api/mentor/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ weekNum }),
        });
        await loadState(weekNum);
      } catch {
        // Retry on next 15s tick or session close
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [authenticated, autoSync, state?.sheetsConfigured, weekNum, loadState]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError("");
    const res = await fetch("/api/mentor/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: pinInput }),
    });
    const d = await res.json();
    if (!res.ok) {
      setLoginError(d.error || "Invalid PIN");
      return;
    }
    setAuthenticated(true);
    setPinInput("");
  }

  async function handleLogout() {
    await fetch("/api/mentor/login", { method: "DELETE" });
    setAuthenticated(false);
    setState(null);
  }

  async function handleToggleSession(isOpen: boolean) {
    setTogglingSession(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/mentor/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekNum, isOpen }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerMsg({ type: "err", text: data.error || "Failed to update session." });
      } else {
        if (!isOpen && data.syncError) {
          setBannerMsg({
            type: "err",
            text: `Session closed, but auto-sync failed: ${data.syncError}. Click Sync Sheet to retry.`,
          });
        } else if (!isOpen && data.autoSynced) {
          setBannerMsg({
            type: "ok",
            text: `Session closed & auto-synced ${data.syncedCount} Week ${weekNum} checkmarks to Attendance Tracker.`,
          });
        }
        await loadState(weekNum);
      }
    } finally {
      setTogglingSession(false);
    }
  }

  async function handleManualToggle(student: StudentRow) {
    await fetch("/api/mentor/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        weekNum,
        studentIdFk: student.id,
        present: !student.present,
      }),
    });
    await loadState(weekNum);
  }

  async function handleSyncSheet() {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/mentor/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekNum }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerMsg({ type: "err", text: data.error || "Sync failed." });
      } else if (!data.configured) {
        setBannerMsg({
          type: "err",
          text: "Google Service Account env vars are not configured yet (running in local mode).",
        });
      } else {
        setBannerMsg({
          type: "ok",
          text: `Synced ${data.syncedCount} Week ${weekNum} checkmarks to Attendance Tracker.`,
        });
      }
      await loadState(weekNum);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }

  async function handleAddStudent(e: React.FormEvent) {
    e.preventDefault();
    setAddingStudent(true);
    setBannerMsg(null);
    try {
      const res = await fetch("/api/mentor/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: newFullName,
          studentId: newStudentId,
          groupNum: newGroupNum,
          telegram: newTelegram,
          phone: newPhone,
          activeWeek: weekNum,
          markPresent: newMarkPresent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBannerMsg({ type: "err", text: data.error || "Failed to add student." });
        return;
      }
      setShowAddModal(false);
      setNewFullName("");
      setNewStudentId("");
      setNewTelegram("");
      setNewPhone("");
      setBannerMsg({
        type: "ok",
        text: `Added ${data.student.fullName} (Group ${data.student.groupNum})${
          data.sheetUpdated ? " & synced directly to Google Sheet!" : " to app roster."
        }`,
      });
      await loadState(weekNum);
    } finally {
      setAddingStudent(false);
    }
  }

  const activeSession = state?.sessions.find((s) => s.weekNum === weekNum);
  const totalStudents = state?.students.length || 0;
  const totalPresent = state?.students.filter((s) => s.present).length || 0;

  const groupStats = useMemo(() => {
    return [1, 2, 3, 4, 5].map((g) => {
      const grp = (state?.students || []).filter((s) => s.groupNum === g);
      const pres = grp.filter((s) => s.present).length;
      return {
        groupNum: g,
        total: grp.length,
        present: pres,
        pct: grp.length ? Math.round((pres / grp.length) * 100) : 0,
      };
    });
  }, [state?.students]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (state?.students || []).filter((s) => {
      if (groupFilter !== "all" && s.groupNum !== groupFilter) return false;
      if (statusFilter === "present" && !s.present) return false;
      if (statusFilter === "absent" && s.present) return false;
      if (
        q &&
        !s.fullName.toLowerCase().includes(q) &&
        !s.studentId.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [state?.students, groupFilter, statusFilter, search]);

  if (!authChecked) {
    return (
      <main className="flex-1 flex items-center justify-center p-6 text-slate-500 text-sm">
        Checking mentor session...
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="flex-1 flex flex-col bg-[#F8FAFD] text-[#202124]">
        <GoogleBar />
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden">
            <div className="p-6 space-y-5">
              <div className="flex items-center justify-between">
                <Link href="/" className="text-xs text-slate-600 hover:text-[#1A73E8] inline-flex items-center gap-1 font-medium">
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </Link>
                <span className="inline-flex items-center gap-2 text-xs font-bold text-[#1A73E8]">
                  <GoogleDots />
                  <span>MENTOR ACCESS</span>
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#E8F0FE] text-[#1A73E8] flex items-center justify-center">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-slate-900">Mentor Console</h1>
                  <p className="text-xs text-slate-600">Enter your mentor PIN to manage today&apos;s session</p>
                </div>
              </div>

              <form onSubmit={handleLogin} className="space-y-3">
                <input
                  type="password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Mentor PIN"
                  autoFocus
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4285F4]"
                />
                {loginError && <p className="text-xs text-[#C5221F] font-medium">{loginError}</p>}
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold text-sm shadow-xs"
                >
                  Sign In
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 bg-[#F8FAFD] p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Top Bar */}
        <header className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <GoogleBar />
          <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <GoogleDots />
                <span className="font-bold text-slate-800">GDG on Campus · AASTU — Mentor Console</span>
                <span>·</span>
                <span className="px-2 py-0.5 rounded-full bg-[#E8F0FE] text-[#1967D2] font-semibold text-[11px]">
                  {state?.mode === "supabase" ? "Live Database" : "Local Demo Mode"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={weekNum}
                  onChange={(e) => setWeekNum(Number(e.target.value))}
                  className="bg-slate-50 border border-slate-300 text-slate-900 rounded-xl px-3 py-1.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#4285F4]"
                >
                  {(state?.sessions || []).map((s) => (
                    <option key={s.weekNum} value={s.weekNum}>
                      Week {s.weekNum}: {s.topic} {s.isOpen ? " (LIVE)" : ""}
                    </option>
                  ))}
                </select>

                {activeSession?.isOpen ? (
                  <button
                    onClick={() => handleToggleSession(false)}
                    disabled={togglingSession}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#D93025] hover:bg-[#B31412] text-white text-xs font-bold shadow-xs"
                  >
                    <Square className="w-3.5 h-3.5" /> Close Session
                  </button>
                ) : (
                  <button
                    onClick={() => handleToggleSession(true)}
                    disabled={togglingSession}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1E8E3E] hover:bg-[#137333] text-white text-xs font-bold shadow-xs"
                  >
                    <Play className="w-3.5 h-3.5" /> Open Check-In
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowAddModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1A73E8] hover:bg-[#1557B0] text-white text-xs font-bold shadow-xs"
              >
                <UserPlus className="w-4 h-4" /> Add Unlisted Student
              </button>

              <button
                onClick={handleSyncSheet}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E6F4EA] hover:bg-[#CEEAD6] text-[#137333] border border-[#34A853]/30 text-xs font-bold disabled:opacity-50"
              >
                <FileSpreadsheet className="w-4 h-4" />
                {syncing ? "Saving..." : `Sync Sheet (${state?.unsyncedCount ?? 0} pending)`}
              </button>

              {state?.sheetsConfigured && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSync}
                    onChange={(e) => setAutoSync(e.target.checked)}
                  />
                  Auto-Sync (15s)
                </label>
              )}

              <button
                onClick={() => setProjectorMode((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                title="Toggle Projector View"
              >
                {projectorMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                {projectorMode ? "Exit Projector" : "Projector QR"}
              </button>

              <button
                onClick={handleLogout}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600"
                title="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {bannerMsg && (
          <div
            className={`rounded-xl px-4 py-3 text-sm font-medium flex items-center justify-between border ${
              bannerMsg.type === "ok"
                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                : "bg-amber-50 border-amber-200 text-amber-900"
            }`}
          >
            <span>{bannerMsg.text}</span>
            <button onClick={() => setBannerMsg(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Projector QR + Live Totals */}
        <section className={`grid gap-5 ${projectorMode ? "grid-cols-1" : "lg:grid-cols-12"}`}>
          <div
            className={`bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col items-center text-center justify-between ${
              projectorMode ? "max-w-2xl mx-auto w-full py-10" : "lg:col-span-5"
            }`}
          >
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-800">
                <QrCode className="w-3.5 h-3.5 text-blue-600" />
                WEEK {weekNum} · {activeSession?.topic}
              </div>
              <p className="text-xs text-slate-500">
                {activeSession?.isOpen
                  ? "Scan with your phone camera or the /checkin QR scanner"
                  : "Session paused — click Open Check-In above to accept scans"}
              </p>
            </div>

            <div className="my-4 relative">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Live Rotating Attendance QR Code"
                  className={`rounded-xl border-4 ${
                    activeSession?.isOpen ? "border-emerald-500" : "border-slate-300 opacity-60"
                  } ${projectorMode ? "w-80 h-80" : "w-60 h-60"}`}
                />
              ) : (
                <div className="w-60 h-60 rounded-xl bg-slate-100 animate-pulse" />
              )}
            </div>

            <div className="w-full max-w-xs space-y-2">
              <div className="bg-slate-900 text-white rounded-xl py-2.5 px-4 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-300 shrink-0">6-Digit PIN</span>
                <span className="text-2xl font-mono font-bold tracking-[0.16em] text-amber-300">
                  {state?.qr?.pin || "------"}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Rotates every 20s</span>
                  <span className="font-mono font-semibold">{secondsLeft}s</span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-500"
                    style={{ width: `${Math.min(100, (secondsLeft / 20) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Live Group Progress & Recent Check-ins */}
          {!projectorMode && (
            <div className="lg:col-span-7 space-y-5">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider">
                      Week {weekNum} Live Attendance
                    </h2>
                    <p className="text-3xl font-bold text-slate-900 mt-0.5">
                      {totalPresent}{" "}
                      <span className="text-base font-medium text-slate-500">
                        / {totalStudents} students ({totalStudents ? Math.round((totalPresent / totalStudents) * 100) : 0}%)
                      </span>
                    </p>
                  </div>
                  <button
                    onClick={() => loadState(weekNum)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {groupStats.map((g) => (
                    <div
                      key={g.groupNum}
                      className={`rounded-xl border-l-4 p-3 ${GROUP_STYLES[g.groupNum].card}`}
                    >
                      <p className="text-xs font-bold text-slate-700">Group {g.groupNum}</p>
                      <p className="text-lg font-bold text-slate-900">
                        {g.present}/{g.total}
                      </p>
                      <p className="text-[11px] font-semibold text-slate-600">{g.pct}%</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Latest Check-Ins (Week {weekNum})
                </h3>
                {state?.recentCheckins.length ? (
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                    {state.recentCheckins.map((c) => (
                      <div
                        key={c.studentIdFk}
                        className="py-2 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-900">{c.fullName}</span>
                          <span className="ml-2 font-mono text-slate-500">{c.studentId}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full font-semibold ${
                              GROUP_STYLES[c.groupNum]?.badge
                            }`}
                          >
                            G{c.groupNum}
                          </span>
                          <span className="text-slate-400 uppercase text-[10px]">{c.source}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No check-ins recorded for Week {weekNum} yet.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Full Cohort Table with Manual Overrides */}
        {!projectorMode && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or ETS ID..."
                    className="pl-9 pr-3 py-1.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <select
                  value={groupFilter}
                  onChange={(e) =>
                    setGroupFilter(e.target.value === "all" ? "all" : Number(e.target.value))
                  }
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="all">All Groups</option>
                  {[1, 2, 3, 4, 5].map((g) => (
                    <option key={g} value={g}>
                      Group {g}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="all">All Statuses</option>
                  <option value="present">Present Only</option>
                  <option value="absent">Not Checked In</option>
                </select>
              </div>
              <span className="text-xs text-slate-500">
                Showing {filteredStudents.length} of {totalStudents} students
              </span>
            </div>

            <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-900 text-white text-xs uppercase sticky top-0">
                  <tr>
                    <th className="px-4 py-3">Group</th>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-4 py-3">Student ID</th>
                    <th className="px-4 py-3">Status (Week {weekNum})</th>
                    <th className="px-4 py-3 text-right">Manual Toggle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                            GROUP_STYLES[s.groupNum]?.badge
                          }`}
                        >
                          Group {s.groupNum}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {s.fullName}
                        {s.isWalkin && (
                          <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-800 font-bold">
                            WALK-IN
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                        {s.studentId}
                      </td>
                      <td className="px-4 py-2.5">
                        {s.present ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                            <Check className="w-3.5 h-3.5" /> Present
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500">
                            Absent
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => handleManualToggle(s)}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                            s.present
                              ? "border-slate-300 text-slate-700 hover:bg-slate-100"
                              : "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
                          }`}
                        >
                          {s.present ? "Undo" : "Mark Present"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* Add Unlisted / Walk-in Student Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/60 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Add Unlisted Student</h2>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Adds the student to your live tracker{state?.sheetsConfigured ? " and inserts them directly into Attendance Tracker & Group Submissions in Google Sheets" : ""}.
            </p>

            <form onSubmit={handleAddStudent} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700">Full Name *</label>
                <input
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="e.g. Soliyana Aweke"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Student ID *</label>
                  <input
                    required
                    value={newStudentId}
                    onChange={(e) => setNewStudentId(e.target.value)}
                    placeholder="ETS1423/18"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Assign Group *</label>
                  <select
                    value={newGroupNum}
                    onChange={(e) => setNewGroupNum(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {[1, 2, 3, 4, 5].map((g) => (
                      <option key={g} value={g}>
                        Group {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">Telegram (optional)</label>
                  <input
                    value={newTelegram}
                    onChange={(e) => setNewTelegram(e.target.value)}
                    placeholder="@username"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Phone (optional)</label>
                  <input
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="09..."
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 pt-1">
                <input
                  type="checkbox"
                  checked={newMarkPresent}
                  onChange={(e) => setNewMarkPresent(e.target.checked)}
                />
                Mark Present for Week {weekNum} immediately
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingStudent}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {addingStudent ? "Saving..." : "Add Student"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
