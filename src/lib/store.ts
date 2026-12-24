import fs from "fs";
import path from "path";
import crypto from "crypto";
import initialRoster from "../data/initial-roster.json";
import {
  findStudentByIdInput,
  formatCanonicalStudentId,
  normalizeStudentId,
  RosterStudent,
} from "./roster";
import { broadcastMentorRefresh, getSupabaseAdmin, isSupabaseConfigured } from "./supabase";
import { insertStudentIntoGoogleSheet, isSheetsConfigured, syncWeekToGoogleSheet } from "./sheets-sync";

export interface SessionRecord {
  weekNum: number;
  topic: string;
  isOpen: boolean;
  openedAt?: string | null;
  closedAt?: string | null;
}

export interface AttendanceRecord {
  studentIdFk: string;
  studentId: string;
  studentIdNorm: string;
  fullName: string;
  groupNum: number;
  checkedInAt: string;
  source: "qr" | "pin" | "mentor" | "sheet_seed";
  syncedToSheet: boolean;
}

export interface MentorWeekState {
  mode: "supabase" | "local-demo";
  sheetsConfigured: boolean;
  sessions: SessionRecord[];
  activeWeek: number;
  students: Array<
    RosterStudent & {
      id: string;
      present: boolean;
      checkedInAt?: string | null;
      source?: string | null;
      syncedToSheet?: boolean;
    }
  >;
  recentCheckins: AttendanceRecord[];
  unsyncedCount: number;
}

interface LocalState {
  sessions: SessionRecord[];
  students: Array<RosterStudent & { id: string }>;
  logs: Array<{
    id: string;
    weekNum: number;
    studentIdFk: string;
    deviceHash: string | null;
    source: "qr" | "pin" | "mentor" | "sheet_seed";
    checkedInAt: string;
    syncedToSheet: boolean;
  }>;
}

const LOCAL_STATE_PATH = path.join(process.cwd(), "src", "data", ".local-attendance-state.json");

function createInitialLocalState(): LocalState {
  const students = initialRoster.students.map((s) => ({
    id: crypto.randomUUID(),
    fullName: s.fullName,
    studentId: s.studentId,
    studentIdNorm: s.studentIdNorm,
    groupNum: s.groupNum,
    sheetRow: s.sheetRow,
    telegram: s.telegram || null,
    phone: s.phone || null,
    isWalkin: false,
  }));

  const logs: LocalState["logs"] = [];
  initialRoster.students.forEach((s, idx) => {
    if (s.w1Present) {
      logs.push({
        id: crypto.randomUUID(),
        weekNum: 1,
        studentIdFk: students[idx].id,
        deviceHash: null,
        source: "sheet_seed",
        checkedInAt: new Date().toISOString(),
        syncedToSheet: true,
      });
    }
  });

  const sessions: SessionRecord[] = initialRoster.topics.map((t) => ({
    weekNum: t.week,
    topic: t.topic,
    isOpen: false,
    openedAt: null,
    closedAt: null,
  }));

  return { sessions, students, logs };
}

function readLocalState(): LocalState {
  if (!fs.existsSync(LOCAL_STATE_PATH)) {
    const init = createInitialLocalState();
    fs.writeFileSync(LOCAL_STATE_PATH, JSON.stringify(init, null, 2), "utf8");
    return init;
  }
  return JSON.parse(fs.readFileSync(LOCAL_STATE_PATH, "utf8")) as LocalState;
}

function writeLocalState(state: LocalState) {
  fs.writeFileSync(LOCAL_STATE_PATH, JSON.stringify(state, null, 2), "utf8");
}

export async function getAllSessions(): Promise<SessionRecord[]> {
  if (!isSupabaseConfigured()) {
    return readLocalState().sessions;
  }
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("sessions")
    .select("week_num, topic, is_open, opened_at, closed_at")
    .order("week_num", { ascending: true });
  if (error) throw error;
  return (data || []).map((r) => ({
    weekNum: r.week_num,
    topic: r.topic,
    isOpen: r.is_open,
    openedAt: r.opened_at,
    closedAt: r.closed_at,
  }));
}

export async function getActiveOpenSession(): Promise<SessionRecord | null> {
  const sessions = await getAllSessions();
  return sessions.find((s) => s.isOpen) || null;
}

export async function lookupStudent(rawId: string): Promise<{
  match: (RosterStudent & { id: string }) | null;
  ambiguous: boolean;
}> {
  if (!isSupabaseConfigured()) {
    const st = readLocalState();
    return findStudentByIdInput(st.students, rawId);
  }
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("students")
    .select("id, full_name, student_id, student_id_norm, group_num, sheet_row, telegram, phone, is_walkin");
  if (error) throw error;
  const list = (data || []).map((r) => ({
    id: r.id as string,
    fullName: r.full_name as string,
    studentId: r.student_id as string,
    studentIdNorm: r.student_id_norm as string,
    groupNum: r.group_num as number,
    sheetRow: r.sheet_row as number | null,
    telegram: r.telegram as string | null,
    phone: r.phone as string | null,
    isWalkin: r.is_walkin as boolean,
  }));
  return findStudentByIdInput(list, rawId);
}

export async function recordStudentCheckIn(params: {
  weekNum: number;
  studentIdInput: string;
  deviceHash: string | null;
  source: "qr" | "pin" | "mentor";
}): Promise<
  | { ok: true; student: RosterStudent & { id: string }; alreadyCheckedIn: boolean }
  | { ok: false; code: string; message: string; status: number }
> {
  const { weekNum, studentIdInput, deviceHash, source } = params;
  const { match, ambiguous } = await lookupStudent(studentIdInput);

  if (ambiguous) {
    return {
      ok: false,
      code: "AMBIGUOUS_ID",
      message: "Multiple IDs matched. Please enter your full Student ID (e.g. ETS 0056/18).",
      status: 400,
    };
  }
  if (!match) {
    return {
      ok: false,
      code: "NOT_FOUND",
      message:
        "Student ID not found on the tracker yet. Ask a mentor at the front to add you from the Mentor Console.",
      status: 404,
    };
  }

  if (!isSupabaseConfigured()) {
    const st = readLocalState();
    const sess = st.sessions.find((s) => s.weekNum === weekNum);
    if (!sess) return { ok: false, code: "BAD_WEEK", message: "Invalid week.", status: 400 };
    if (source !== "mentor" && !sess.isOpen) {
      return { ok: false, code: "SESSION_CLOSED", message: `Week ${weekNum} check-in is currently closed.`, status: 403 };
    }

    const existingStudent = st.logs.find(
      (l) => l.weekNum === weekNum && l.studentIdFk === match.id
    );
    if (existingStudent) {
      return { ok: true, student: match, alreadyCheckedIn: true };
    }

    if (deviceHash) {
      const existingDevice = st.logs.find(
        (l) => l.weekNum === weekNum && l.deviceHash === deviceHash && l.studentIdFk !== match.id
      );
      if (existingDevice) {
        return {
          ok: false,
          code: "DEVICE_USED",
          message: "This phone/browser has already checked in a student for this week.",
          status: 409,
        };
      }
    }

    st.logs.push({
      id: crypto.randomUUID(),
      weekNum,
      studentIdFk: match.id,
      deviceHash,
      source,
      checkedInAt: new Date().toISOString(),
      syncedToSheet: false,
    });
    writeLocalState(st);
    return { ok: true, student: match, alreadyCheckedIn: false };
  }

  const sb = getSupabaseAdmin();
  if (source !== "mentor") {
    const { data: sess } = await sb
      .from("sessions")
      .select("is_open")
      .eq("week_num", weekNum)
      .single();
    if (!sess?.is_open) {
      return { ok: false, code: "SESSION_CLOSED", message: `Week ${weekNum} check-in is currently closed.`, status: 403 };
    }
  }

  const { data: existing } = await sb
    .from("attendance_logs")
    .select("id")
    .eq("week_num", weekNum)
    .eq("student_id_fk", match.id)
    .maybeSingle();

  if (existing) {
    return { ok: true, student: match, alreadyCheckedIn: true };
  }

  const { error } = await sb.from("attendance_logs").insert({
    week_num: weekNum,
    student_id_fk: match.id,
    device_hash: deviceHash,
    source,
    synced_to_sheet: false,
  });

  if (error) {
    if (error.code === "23505") {
      if (error.message.includes("idx_unique_device_week")) {
        return {
          ok: false,
          code: "DEVICE_USED",
          message: "This phone/browser has already checked in a student for this week.",
          status: 409,
        };
      }
      return { ok: true, student: match, alreadyCheckedIn: true };
    }
    throw error;
  }

  await broadcastMentorRefresh(weekNum);
  return { ok: true, student: match, alreadyCheckedIn: false };
}

export async function setSessionOpenState(weekNum: number, isOpen: boolean): Promise<SessionRecord[]> {
  if (!isSupabaseConfigured()) {
    const st = readLocalState();
    const now = new Date().toISOString();
    st.sessions = st.sessions.map((s) => {
      if (s.weekNum === weekNum) {
        return {
          ...s,
          isOpen,
          openedAt: isOpen ? now : s.openedAt,
          closedAt: isOpen ? null : now,
        };
      }
      // Opening one week closes any previously open week so students don't accidentally scan into wrong week
      return isOpen && s.isOpen ? { ...s, isOpen: false, closedAt: now } : s;
    });
    writeLocalState(st);
    return st.sessions;
  }

  const sb = getSupabaseAdmin();
  const now = new Date().toISOString();
  if (isOpen) {
    await sb.from("sessions").update({ is_open: false, closed_at: now, updated_at: now }).eq("is_open", true);
    await sb
      .from("sessions")
      .update({ is_open: true, opened_at: now, closed_at: null, updated_at: now })
      .eq("week_num", weekNum);
  } else {
    await sb
      .from("sessions")
      .update({ is_open: false, closed_at: now, updated_at: now })
      .eq("week_num", weekNum);
  }
  await broadcastMentorRefresh(weekNum);
  return getAllSessions();
}

export async function setManualStudentAttendance(
  weekNum: number,
  studentIdFk: string,
  present: boolean
): Promise<void> {
  if (!isSupabaseConfigured()) {
    const st = readLocalState();
    const idx = st.logs.findIndex(
      (l) => l.weekNum === weekNum && l.studentIdFk === studentIdFk
    );
    if (present && idx === -1) {
      st.logs.push({
        id: crypto.randomUUID(),
        weekNum,
        studentIdFk,
        deviceHash: null,
        source: "mentor",
        checkedInAt: new Date().toISOString(),
        syncedToSheet: false,
      });
    } else if (!present && idx !== -1) {
      st.logs.splice(idx, 1);
    }
    writeLocalState(st);
    return;
  }

  const sb = getSupabaseAdmin();
  if (present) {
    await sb
      .from("attendance_logs")
      .upsert(
        {
          week_num: weekNum,
          student_id_fk: studentIdFk,
          device_hash: null,
          source: "mentor",
          synced_to_sheet: false,
        },
        { onConflict: "week_num,student_id_fk", ignoreDuplicates: true }
      );
  } else {
    await sb
      .from("attendance_logs")
      .delete()
      .eq("week_num", weekNum)
      .eq("student_id_fk", studentIdFk);
  }
  await broadcastMentorRefresh(weekNum);
}

export async function addUnlistedStudent(params: {
  fullName: string;
  studentId: string;
  groupNum: number;
  telegram?: string;
  phone?: string;
  activeWeek?: number;
  markPresent?: boolean;
}): Promise<{
  student: RosterStudent & { id: string };
  sheetUpdated: boolean;
}> {
  const fullName = params.fullName.trim().replace(/\s+/g, " ");
  const studentId = formatCanonicalStudentId(params.studentId);
  const studentIdNorm = normalizeStudentId(studentId);
  if (!fullName || !studentIdNorm || params.groupNum < 1 || params.groupNum > 5) {
    throw new Error("Valid Full Name, Student ID, and Group (1-5) are required.");
  }

  let newStudent: RosterStudent & { id: string };

  if (!isSupabaseConfigured()) {
    const st = readLocalState();
    if (st.students.some((s) => s.studentIdNorm === studentIdNorm)) {
      throw new Error(`Student ID ${studentId} already exists in the roster.`);
    }
    newStudent = {
      id: crypto.randomUUID(),
      fullName,
      studentId,
      studentIdNorm,
      groupNum: params.groupNum,
      sheetRow: null,
      telegram: params.telegram?.trim() || null,
      phone: params.phone?.trim() || null,
      isWalkin: true,
    };
    st.students.push(newStudent);
    if (params.markPresent && params.activeWeek) {
      st.logs.push({
        id: crypto.randomUUID(),
        weekNum: params.activeWeek,
        studentIdFk: newStudent.id,
        deviceHash: null,
        source: "mentor",
        checkedInAt: new Date().toISOString(),
        syncedToSheet: isSheetsConfigured(),
      });
    }
    writeLocalState(st);
  } else {
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("students")
      .insert({
        full_name: fullName,
        student_id: studentId,
        student_id_norm: studentIdNorm,
        group_num: params.groupNum,
        telegram: params.telegram?.trim() || null,
        phone: params.phone?.trim() || null,
        is_walkin: true,
      })
      .select("id, full_name, student_id, student_id_norm, group_num, sheet_row, telegram, phone, is_walkin")
      .single();

    if (error) {
      if (error.code === "23505") {
        throw new Error(`Student ID ${studentId} already exists in the roster.`);
      }
      throw error;
    }

    newStudent = {
      id: data.id,
      fullName: data.full_name,
      studentId: data.student_id,
      studentIdNorm: data.student_id_norm,
      groupNum: data.group_num,
      sheetRow: data.sheet_row,
      telegram: data.telegram,
      phone: data.phone,
      isWalkin: data.is_walkin,
    };

    if (params.markPresent && params.activeWeek) {
      await sb.from("attendance_logs").insert({
        week_num: params.activeWeek,
        student_id_fk: newStudent.id,
        device_hash: null,
        source: "mentor",
        synced_to_sheet: isSheetsConfigured(),
      });
    }
  }

  let sheetUpdated = false;
  if (isSheetsConfigured()) {
    const sheetRes = await insertStudentIntoGoogleSheet({
      fullName,
      studentId,
      groupNum: params.groupNum,
      activeWeek: params.activeWeek,
      markPresent: params.markPresent,
    });
    sheetUpdated = sheetRes.configured;
    if (sheetRes.attRow1 && isSupabaseConfigured()) {
      await getSupabaseAdmin()
        .from("students")
        .update({ sheet_row: sheetRes.attRow1 })
        .eq("id", newStudent.id);
    }
  }

  if (params.activeWeek) await broadcastMentorRefresh(params.activeWeek);
  return { student: newStudent, sheetUpdated };
}

export async function getMentorWeekState(weekNum: number): Promise<MentorWeekState> {
  if (!isSupabaseConfigured()) {
    const st = readLocalState();
    const weekLogs = st.logs.filter((l) => l.weekNum === weekNum);
    const logByStudent = new Map(weekLogs.map((l) => [l.studentIdFk, l]));

    const students = st.students
      .slice()
      .sort((a, b) => a.groupNum - b.groupNum || a.fullName.localeCompare(b.fullName))
      .map((s) => {
        const log = logByStudent.get(s.id);
        return {
          ...s,
          present: Boolean(log),
          checkedInAt: log?.checkedInAt || null,
          source: log?.source || null,
          syncedToSheet: log?.syncedToSheet ?? false,
        };
      });

    const recentCheckins: AttendanceRecord[] = weekLogs
      .slice()
      .sort((a, b) => b.checkedInAt.localeCompare(a.checkedInAt))
      .slice(0, 25)
      .map((l) => {
        const stu = st.students.find((s) => s.id === l.studentIdFk)!;
        return {
          studentIdFk: stu.id,
          studentId: stu.studentId,
          studentIdNorm: stu.studentIdNorm,
          fullName: stu.fullName,
          groupNum: stu.groupNum,
          checkedInAt: l.checkedInAt,
          source: l.source,
          syncedToSheet: l.syncedToSheet,
        };
      });

    return {
      mode: "local-demo",
      sheetsConfigured: isSheetsConfigured(),
      sessions: st.sessions,
      activeWeek: weekNum,
      students,
      recentCheckins,
      unsyncedCount: weekLogs.filter((l) => !l.syncedToSheet).length,
    };
  }

  const sb = getSupabaseAdmin();
  const [sessionsRes, studentsRes, logsRes] = await Promise.all([
    sb.from("sessions").select("week_num, topic, is_open, opened_at, closed_at").order("week_num"),
    sb.from("students").select("id, full_name, student_id, student_id_norm, group_num, sheet_row, telegram, phone, is_walkin"),
    sb.from("attendance_logs").select("student_id_fk, source, checked_in_at, synced_to_sheet").eq("week_num", weekNum),
  ]);

  if (sessionsRes.error) throw sessionsRes.error;
  if (studentsRes.error) throw studentsRes.error;
  if (logsRes.error) throw logsRes.error;

  const logs = logsRes.data || [];
  const logByStudent = new Map(logs.map((l) => [l.student_id_fk as string, l]));

  const students = (studentsRes.data || [])
    .map((r) => {
      const log = logByStudent.get(r.id as string);
      return {
        id: r.id as string,
        fullName: r.full_name as string,
        studentId: r.student_id as string,
        studentIdNorm: r.student_id_norm as string,
        groupNum: r.group_num as number,
        sheetRow: r.sheet_row as number | null,
        telegram: r.telegram as string | null,
        phone: r.phone as string | null,
        isWalkin: r.is_walkin as boolean,
        present: Boolean(log),
        checkedInAt: (log?.checked_in_at as string) || null,
        source: (log?.source as string) || null,
        syncedToSheet: Boolean(log?.synced_to_sheet),
      };
    })
    .sort((a, b) => a.groupNum - b.groupNum || a.fullName.localeCompare(b.fullName));

  const studentById = new Map(students.map((s) => [s.id, s]));
  const recentCheckins: AttendanceRecord[] = logs
    .slice()
    .sort((a, b) => String(b.checked_in_at).localeCompare(String(a.checked_in_at)))
    .slice(0, 25)
    .flatMap((l) => {
      const s = studentById.get(l.student_id_fk as string);
      if (!s) return [];
      return [
        {
          studentIdFk: s.id,
          studentId: s.studentId,
          studentIdNorm: s.studentIdNorm,
          fullName: s.fullName,
          groupNum: s.groupNum,
          checkedInAt: l.checked_in_at as string,
          source: l.source as AttendanceRecord["source"],
          syncedToSheet: Boolean(l.synced_to_sheet),
        },
      ];
    });

  return {
    mode: "supabase",
    sheetsConfigured: isSheetsConfigured(),
    sessions: (sessionsRes.data || []).map((r) => ({
      weekNum: r.week_num,
      topic: r.topic,
      isOpen: r.is_open,
      openedAt: r.opened_at,
      closedAt: r.closed_at,
    })),
    activeWeek: weekNum,
    students,
    recentCheckins,
    unsyncedCount: logs.filter((l) => !l.synced_to_sheet).length,
  };
}

export const AUTO_SYNC_INTERVAL_MS = 15_000;
const localLastAutoSyncMs = new Map<number, number>();

export async function syncWeekAttendance(weekNum: number) {
  const state = await getMentorWeekState(weekNum);
  const presentStudents = state.students.filter((s) => s.present);
  const result = await syncWeekToGoogleSheet(weekNum, presentStudents);

  if (result.configured) {
    if (isSupabaseConfigured()) {
      await getSupabaseAdmin()
        .from("sessions")
        .update({ updated_at: new Date().toISOString() })
        .eq("week_num", weekNum);
    } else {
      localLastAutoSyncMs.set(weekNum, Date.now());
    }
  }

  if (result.configured && result.syncedStudentIds.length > 0) {
    const syncedSet = new Set(result.syncedStudentIds);
    const syncedFks = presentStudents
      .filter((s) => syncedSet.has(s.studentIdNorm))
      .map((s) => s.id);

    if (!isSupabaseConfigured()) {
      const st = readLocalState();
      st.logs.forEach((l) => {
        if (l.weekNum === weekNum && syncedSet.has(st.students.find((s) => s.id === l.studentIdFk)?.studentIdNorm || "")) {
          l.syncedToSheet = true;
        }
      });
      writeLocalState(st);
    } else if (syncedFks.length > 0) {
      await getSupabaseAdmin()
        .from("attendance_logs")
        .update({ synced_to_sheet: true })
        .eq("week_num", weekNum)
        .in("student_id_fk", syncedFks);
    }
  }
  return result;
}

/**
 * Throttled batched Google Sheets sync safe for concurrent check-in spikes.
 * Uses an atomic Postgres row update on sessions.updated_at so at most one
 * serverless invocation per week hits the Google Sheets API every ~15 seconds.
 */
export async function autoSyncWeekIfDue(
  weekNum: number,
  options?: { force?: boolean }
): Promise<{
  configured: boolean;
  skipped: boolean;
  syncedCount: number;
  reason?: string;
}> {
  if (!isSheetsConfigured()) {
    return { configured: false, skipped: true, syncedCount: 0, reason: "not_configured" };
  }

  const nowMs = Date.now();
  const force = Boolean(options?.force);

  if (!isSupabaseConfigured()) {
    const st = readLocalState();
    const hasUnsynced = st.logs.some((l) => l.weekNum === weekNum && !l.syncedToSheet);
    if (!hasUnsynced) {
      return { configured: true, skipped: true, syncedCount: 0, reason: "no_unsynced" };
    }
    const lastMs = localLastAutoSyncMs.get(weekNum) ?? 0;
    if (!force && nowMs - lastMs < AUTO_SYNC_INTERVAL_MS) {
      return { configured: true, skipped: true, syncedCount: 0, reason: "throttled" };
    }
    localLastAutoSyncMs.set(weekNum, nowMs);
    const res = await syncWeekAttendance(weekNum);
    return { configured: res.configured, skipped: false, syncedCount: res.syncedCount };
  }

  const sb = getSupabaseAdmin();
  const { data: unsyncedRows, error: checkErr } = await sb
    .from("attendance_logs")
    .select("id")
    .eq("week_num", weekNum)
    .eq("synced_to_sheet", false)
    .limit(1);
  if (checkErr) throw checkErr;
  if (!unsyncedRows || unsyncedRows.length === 0) {
    return { configured: true, skipped: true, syncedCount: 0, reason: "no_unsynced" };
  }

  if (!force) {
    const cutoffIso = new Date(nowMs - AUTO_SYNC_INTERVAL_MS).toISOString();
    const { data: claimed, error: claimErr } = await sb
      .from("sessions")
      .update({ updated_at: new Date(nowMs).toISOString() })
      .eq("week_num", weekNum)
      .or(`updated_at.is.null,updated_at.lte.${cutoffIso}`)
      .select("week_num");
    if (claimErr) throw claimErr;
    if (!claimed || claimed.length === 0) {
      return { configured: true, skipped: true, syncedCount: 0, reason: "throttled" };
    }
  }

  const res = await syncWeekAttendance(weekNum);
  return { configured: res.configured, skipped: false, syncedCount: res.syncedCount };
}
