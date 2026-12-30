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
  CalendarDays,
  ChevronDown,
  AlertCircle,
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

  const [weekNum, setWeekNum] = useState<number | null>(null);
  const [showWeekPicker, setShowWeekPicker] = useState(false);
  const [confirmOpenWeek, setConfirmOpenWeek] = useState<number | null>(null);
  const [sessionsList, setSessionsList] = useState<SessionRec[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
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
    async (targetWeek: number) => {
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
        setSessionsList(data.sessions || []);
        setSecondsLeft(Math.max(1, Math.ceil(data.qr.remainingMs / 1000)));
        lastSlotRef.current = data.qr.slot;
      } catch {
        // Retry on next interval
      }
    },
    []
  );

  // Fetch the 11-week session list right after sign-in so mentors must actively pick a week
  const loadSessionsOnly = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await fetch("/api/mentor/state?week=1", { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as MentorState;
      setSessionsList(data.sessions || []);
    } catch {
      // Allow retry from picker
    } finally {
      setLoadingSessions(false);
    }
  }, []);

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
    if (weekNum === null) {
      loadSessionsOnly();
      return;
    }
    loadState(weekNum);
  }, [authenticated, weekNum, loadState, loadSessionsOnly]);

  // Render QR code whenever rotating checkInQuery changes
  useEffect(() => {
    if (!state?.qr?.checkInQuery || weekNum === null) return;
    const origin = window.location.origin;
    const fullUrl = `${origin}/checkin?${state.qr.checkInQuery}`;
    QRCode.toDataURL(fullUrl, {
      width: 720,
      margin: 2,
      color: { dark: "#0F172A", light: "#FFFFFF" },
    }).then(setQrDataUrl);
  }, [state?.qr?.checkInQuery, weekNum]);

  // Lock page scroll & allow Esc to exit full-screen Projector QR mode
  useEffect(() => {
    if (!projectorMode) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProjectorMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [projectorMode]);

  // Countdown + auto-refresh QR slot every 20s and poll state every 4s while live
  useEffect(() => {
    if (!authenticated || weekNum === null) return;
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
    if (!authenticated || weekNum === null || !state?.realtimeEnabled) return;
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
  }, [authenticated, weekNum, state?.realtimeEnabled, loadState]);

  // Batched 15s automatic Google Sheet sync while enabled (uses refs so live check-ins never reset the timer)
  useEffect(() => {
    if (!authenticated || weekNum === null || !autoSync || !state?.sheetsConfigured) return;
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
    setWeekNum(null);
    setState(null);
    setShowWeekPicker(false);
    setConfirmOpenWeek(null);
    setAuthenticated(true);
    setPinInput("");
  }

  async function handleLogout() {
    await fetch("/api/mentor/login", { method: "DELETE" });
    setAuthenticated(false);
    setWeekNum(null);
    setShowWeekPicker(false);
    setConfirmOpenWeek(null);
    setState(null);
  }

  function handleSelectWeek(nextWeek: number) {
    setBannerMsg(null);
    setQrDataUrl("");
    setWeekNum(nextWeek);
    setShowWeekPicker(false);
    setConfirmOpenWeek(null);
  }

  async function handleToggleSession(isOpen: boolean, targetWeek = weekNum) {
    if (targetWeek === null) {
      setShowWeekPicker(true);
      return;
    }
    setTogglingSession(true);
    setBannerMsg(null);
    setConfirmOpenWeek(null);
    try {
      const res = await fetch("/api/mentor/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekNum: targetWeek, isOpen }),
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
            text: `Session closed & auto-synced ${data.syncedCount} Week ${targetWeek} checkmarks to Attendance Tracker.`,
          });
        }
        await loadState(targetWeek);
      }
    } finally {
      setTogglingSession(false);
    }
  }

  async function handleManualToggle(student: StudentRow) {
    if (weekNum === null) return;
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
    if (weekNum === null || syncingRef.current) return;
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
    if (weekNum === null) return;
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

  const allSessions = state?.sessions?.length ? state.sessions : sessionsList;
  const activeSession = weekNum !== null ? allSessions.find((s) => s.weekNum === weekNum) : undefined;
  const liveSessions = allSessions.filter((s) => s.isOpen);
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

  if (weekNum === null) {
    return (
      <main className="flex-1 flex flex-col bg-[#F8FAFD] text-[#202124]">
        <GoogleBar />
        <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-4xl bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden">
            <div className="p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#1A73E8] uppercase tracking-wider">
                    <GoogleDots />
                    <span>GDG on Campus · AASTU — Mentor Console</span>
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 flex items-center gap-2.5">
                    <CalendarDays className="w-7 h-7 text-[#1A73E8]" />
                    Choose Today&apos;s Week
                  </h1>
                  <p className="text-sm text-slate-600">
                    Select the exact week before opening check-in so attendance records go into the right column.
                  </p>
                </div>
                <button
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  <LogOut className="w-4 h-4" /> Sign Out
                </button>
              </div>

              {liveSessions.length > 0 && (
                <div className="rounded-2xl bg-[#E6F4EA] border border-[#34A853]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-[#137333]">
                  <span className="font-semibold">
                    Currently LIVE:{" "}
                    {liveSessions.map((s) => `Week ${s.weekNum} (${s.topic})`).join(", ")}
                  </span>
                  <button
                    onClick={() => handleSelectWeek(liveSessions[0].weekNum)}
                    className="px-3 py-1 rounded-lg bg-[#1E8E3E] hover:bg-[#137333] text-white text-xs font-bold"
                  >
                    Open Week {liveSessions[0].weekNum}
                  </button>
                </div>
              )}

              {loadingSessions && allSessions.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="h-24 rounded-2xl bg-slate-100 animate-pulse" />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {allSessions.map((s) => (
                    <button
                      key={s.weekNum}
                      type="button"
                      onClick={() => handleSelectWeek(s.weekNum)}
                      className={`group text-left rounded-2xl border-2 p-4 transition-all hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#4285F4] ${
                        s.isOpen
                          ? "border-[#1E8E3E] bg-[#E6F4EA]/70 hover:bg-[#E6F4EA]"
                          : "border-slate-200 bg-white hover:border-[#1A73E8] hover:bg-[#E8F0FE]/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold tracking-wide ${
                            s.isOpen
                              ? "bg-[#1E8E3E] text-white"
                              : "bg-[#E8F0FE] text-[#1A73E8] group-hover:bg-[#1A73E8] group-hover:text-white"
                          }`}
                        >
                          WEEK {s.weekNum}
                        </span>
                        {s.isOpen && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#137333]">
                            <span className="w-2 h-2 rounded-full bg-[#1E8E3E] animate-pulse" />
                            LIVE
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-slate-900 leading-snug">{s.topic}</p>
                    </button>
                  ))}
                </div>
              )}

              {allSessions.length === 0 && !loadingSessions && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-center justify-between text-sm text-amber-900">
                  <span>Could not load weeks from the server.</span>
                  <button
                    onClick={loadSessionsOnly}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold"
                  >
                    Retry
                  </button>
                </div>
              )}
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
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <GoogleDots />
                <span className="font-bold text-slate-800">GDG on Campus · AASTU — Mentor Console</span>
                <span>·</span>
                <span className="px-2 py-0.5 rounded-full bg-[#E8F0FE] text-[#1967D2] font-semibold text-[11px]">
                  {state?.mode === "supabase" ? "Live Database" : "Local Demo Mode"}
                </span>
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

            {/* High-Visibility Active Week Bar */}
            <div
              className={`rounded-2xl border-2 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-4 ${
                activeSession?.isOpen
                  ? "border-[#1E8E3E] bg-[#E6F4EA]/70"
                  : "border-[#1A73E8]/40 bg-[#E8F0FE]/60"
              }`}
            >
              <button
                type="button"
                onClick={() => setShowWeekPicker(true)}
                className="group flex flex-wrap items-center gap-3 text-left focus:outline-none"
                title="Click to switch week"
              >
                <span
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm sm:text-base font-extrabold tracking-wide text-white shadow-xs ${
                    activeSession?.isOpen ? "bg-[#1E8E3E]" : "bg-[#1A73E8]"
                  }`}
                >
                  <CalendarDays className="w-4 h-4" />
                  WEEK {weekNum}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base sm:text-lg font-extrabold text-slate-900">
                      {activeSession?.topic || "Loading topic..."}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                        activeSession?.isOpen
                          ? "bg-[#1E8E3E]/15 text-[#137333]"
                          : "bg-slate-200/80 text-slate-700"
                      }`}
                    >
                      {activeSession?.isOpen ? (
                        <>
                          <span className="w-2 h-2 rounded-full bg-[#1E8E3E] animate-pulse" />
                          LIVE
                        </>
                      ) : (
                        "Paused"
                      )}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#1A73E8] group-hover:underline inline-flex items-center gap-1 mt-0.5">
                    Click to switch week <ChevronDown className="w-3.5 h-3.5" />
                  </p>
                </div>
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowWeekPicker(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs sm:text-sm font-bold shadow-xs"
                >
                  <CalendarDays className="w-4 h-4 text-[#1A73E8]" /> Switch Week
                </button>

                {activeSession?.isOpen ? (
                  <button
                    onClick={() => handleToggleSession(false)}
                    disabled={togglingSession}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#D93025] hover:bg-[#B31412] text-white text-xs sm:text-sm font-bold shadow-xs disabled:opacity-50"
                  >
                    <Square className="w-4 h-4" /> Close Week {weekNum} Session
                  </button>
                ) : (
                  <button
                    onClick={() => setConfirmOpenWeek(weekNum)}
                    disabled={togglingSession}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1E8E3E] hover:bg-[#137333] text-white text-xs sm:text-sm font-bold shadow-xs disabled:opacity-50"
                  >
                    <Play className="w-4 h-4" /> Open Week {weekNum} Check-In
                  </button>
                )}
              </div>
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

        {/* QR Card + Live Totals */}
        <section className="grid gap-5 lg:grid-cols-12">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col items-center text-center justify-between lg:col-span-5">
            <div className="space-y-2 w-full">
              <div
                className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-sm font-extrabold tracking-wide ${
                  activeSession?.isOpen
                    ? "bg-[#1E8E3E] text-white"
                    : "bg-[#E8F0FE] text-[#1A73E8] border border-[#1A73E8]/30"
                }`}
              >
                <QrCode className="w-4 h-4" />
                WEEK {weekNum} · {activeSession?.topic}
              </div>
              <p className="text-xs text-slate-500">
                {activeSession?.isOpen
                  ? "Scan with your phone camera or the /checkin QR scanner"
                  : `Session paused — click Open Week ${weekNum} Check-In above to accept scans`}
              </p>
            </div>

            <div className="my-4 relative">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Live Rotating Attendance QR Code"
                  className={`w-60 h-60 rounded-xl border-4 ${
                    activeSession?.isOpen ? "border-emerald-500" : "border-slate-300 opacity-60"
                  }`}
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
        </section>

        {/* Full Cohort Table with Manual Overrides */}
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
      </div>

      {/* Full-Screen No-Scroll Projector QR Overlay */}
      {projectorMode && (
        <div className="fixed inset-0 z-50 h-[100dvh] w-screen overflow-hidden flex flex-col bg-white text-slate-900">
          <GoogleBar />

          <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-[#F8FAFD]">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-sm font-extrabold tracking-wide text-white shrink-0 ${
                  activeSession?.isOpen ? "bg-[#1E8E3E]" : "bg-[#1A73E8]"
                }`}
              >
                <QrCode className="w-4 h-4" />
                WEEK {weekNum}
              </span>
              <span className="text-sm sm:text-lg font-extrabold text-slate-900 truncate">
                {activeSession?.topic}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold uppercase shrink-0 ${
                  activeSession?.isOpen
                    ? "bg-[#E6F4EA] text-[#137333]"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {activeSession?.isOpen ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-[#1E8E3E] animate-pulse" />
                    LIVE
                  </>
                ) : (
                  "Paused"
                )}
              </span>
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-700 shrink-0">
                {totalPresent} / {totalStudents} checked in
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeSession?.isOpen ? (
                <button
                  type="button"
                  onClick={() => handleToggleSession(false)}
                  disabled={togglingSession}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#D93025] hover:bg-[#B31412] text-white text-xs font-bold disabled:opacity-50"
                >
                  <Square className="w-3.5 h-3.5" /> Close Session
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmOpenWeek(weekNum)}
                  disabled={togglingSession}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E8E3E] hover:bg-[#137333] text-white text-xs font-bold disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" /> Open Check-In
                </button>
              )}

              <button
                type="button"
                onClick={() => setProjectorMode(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold shadow-xs"
              >
                <Minimize2 className="w-4 h-4" /> Exit
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-4 py-3 gap-3 sm:gap-4 text-center">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Week ${weekNum} Live Attendance QR Code`}
                className={`h-[min(62dvh,80vw,540px)] w-[min(62dvh,80vw,540px)] aspect-square object-contain rounded-2xl border-[6px] bg-white shadow-sm ${
                  activeSession?.isOpen ? "border-[#1E8E3E]" : "border-slate-300 opacity-60"
                }`}
              />
            ) : (
              <div className="h-[min(62dvh,80vw,540px)] w-[min(62dvh,80vw,540px)] rounded-2xl bg-slate-100 animate-pulse" />
            )}

            <div className="w-full max-w-md space-y-2 shrink-0">
              <div className="bg-slate-900 text-white rounded-2xl py-2.5 px-5 flex items-center justify-between gap-4 shadow-sm">
                <span className="text-xs sm:text-sm font-semibold text-slate-300 shrink-0">
                  6-Digit Backup PIN
                </span>
                <span className="text-2xl sm:text-4xl font-mono font-extrabold tracking-[0.2em] text-amber-300">
                  {state?.qr?.pin || "------"}
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-600 font-medium">
                  <span>
                    {activeSession?.isOpen
                      ? "Scan at /checkin · Rotates every 20s"
                      : "Session paused — click Open Check-In above"}
                  </span>
                  <span className="font-mono font-bold text-slate-800">{secondsLeft}s</span>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1A73E8] transition-all duration-500"
                    style={{ width: `${Math.min(100, (secondsLeft / 20) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Switch Week Modal */}
      {showWeekPicker && (
        <div className="fixed inset-0 bg-slate-950/60 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
                  <CalendarDays className="w-5 h-5 text-[#1A73E8]" />
                  Select Week
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Choose which week&apos;s QR code and attendance list to manage.
                </p>
              </div>
              <button
                onClick={() => setShowWeekPicker(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {allSessions.map((s) => {
                const isSelected = s.weekNum === weekNum;
                return (
                  <button
                    key={s.weekNum}
                    type="button"
                    onClick={() => handleSelectWeek(s.weekNum)}
                    className={`text-left rounded-2xl border-2 p-3.5 transition-all hover:shadow-sm ${
                      isSelected
                        ? "border-[#1A73E8] bg-[#E8F0FE]"
                        : s.isOpen
                          ? "border-[#1E8E3E] bg-[#E6F4EA]/70 hover:bg-[#E6F4EA]"
                          : "border-slate-200 bg-white hover:border-[#1A73E8]/60 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-lg text-xs font-extrabold ${
                          isSelected
                            ? "bg-[#1A73E8] text-white"
                            : s.isOpen
                              ? "bg-[#1E8E3E] text-white"
                              : "bg-slate-100 text-slate-800"
                        }`}
                      >
                        WEEK {s.weekNum}
                      </span>
                      {s.isOpen && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#137333]">
                          <span className="w-2 h-2 rounded-full bg-[#1E8E3E] animate-pulse" />
                          LIVE
                        </span>
                      )}
                      {isSelected && !s.isOpen && (
                        <span className="text-[11px] font-bold text-[#1A73E8]">Current</span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-slate-900 leading-snug">{s.topic}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Open Check-In Modal (prevents opening the wrong week by accident) */}
      {confirmOpenWeek !== null && (
        <div className="fixed inset-0 bg-slate-950/60 flex items-center justify-center p-4 z-[60]">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#E6F4EA] text-[#1E8E3E] flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Confirm Check-In Week
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Students who scan the QR code or enter the PIN will be marked present in:
                </p>
              </div>
            </div>

            <div className="rounded-2xl border-2 border-[#1E8E3E]/40 bg-[#E6F4EA]/70 p-4 text-center">
              <span className="inline-block px-3 py-1 rounded-lg bg-[#1E8E3E] text-white text-xs font-extrabold tracking-wide mb-2">
                WEEK {confirmOpenWeek}
              </span>
              <p className="text-lg font-extrabold text-slate-900">
                {allSessions.find((s) => s.weekNum === confirmOpenWeek)?.topic}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmOpenWeek(null);
                  setShowWeekPicker(true);
                }}
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-bold"
              >
                Choose Different Week
              </button>
              <button
                type="button"
                disabled={togglingSession}
                onClick={() => handleToggleSession(true, confirmOpenWeek)}
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#1E8E3E] hover:bg-[#137333] text-white text-sm font-bold disabled:opacity-50"
              >
                {togglingSession ? "Opening..." : `Open Week ${confirmOpenWeek}`}
              </button>
            </div>
          </div>
        </div>
      )}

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
