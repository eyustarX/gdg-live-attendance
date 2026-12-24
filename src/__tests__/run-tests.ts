import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import initialRoster from "../data/initial-roster.json";
import { findStudentByIdInput, formatCanonicalStudentId, normalizeStudentId } from "../lib/roster";
import { parseAttendanceQr } from "../components/QrScanner";
import { mintQrPayload, QR_SLOT_SECONDS, verifyQrOrPin } from "../lib/qr-token";
import { getQrSecret, signMentorSession, verifyMentorToken } from "../lib/mentor-auth";
import {
  addUnlistedStudent,
  autoSyncWeekIfDue,
  getMentorWeekState,
  lookupStudent,
  recordStudentCheckIn,
  setManualStudentAttendance,
  setSessionOpenState,
} from "../lib/store";

async function run() {
  // 1. Verify Student ID normalization across all 156 live students
  assert.equal(initialRoster.students.length, 156, "Expected 156 initial students");
  assert.equal(normalizeStudentId("ETS 0056/18"), "ets005618");
  assert.equal(normalizeStudentId("ETS-0057-19"), "ets005719");

  for (const s of initialRoster.students) {
    const res = findStudentByIdInput(initialRoster.students, s.studentId);
    assert.ok(res.match, `Failed exact match for ${s.fullName} (${s.studentId})`);
    assert.equal(res.match.studentIdNorm, s.studentIdNorm);
  }

  // Fuzzy stripped-prefix match (e.g. typing 0056/18 matches ETS0056/18)
  const fuzzy = findStudentByIdInput(initialRoster.students, "0056/18");
  assert.equal(fuzzy.match?.fullName, "Abenezer Biruk Miriye");

  // Verify canonical ID formatter & lookup for digits-only/lowercase IDs
  assert.equal(formatCanonicalStudentId("ets 0074/18"), "ETS0074/18");
  assert.equal(formatCanonicalStudentId("0323/18"), "ETS0323/18");
  assert.equal(formatCanonicalStudentId("1234"), "ETS1234");
  assert.equal(formatCanonicalStudentId("0819\\19"), "ETS0819/19");
  assert.equal(formatCanonicalStudentId("RR0003/17"), "RR0003/17");

  const stdDigits = findStudentByIdInput(initialRoster.students, "0323/18");
  assert.equal(stdDigits.match?.fullName, "Bilise Mitiku");
  assert.equal(stdDigits.match?.studentId, "ETS0323/18");

  // 2. Verify rotating 20s QR token & 6-digit PIN security
  const secret = "test-secret-for-unit-checks-only-32chars";
  const t0 = 1_797_600_000_000;
  const minted = mintQrPayload(2, secret, t0);
  assert.match(minted.pin, /^\d{6}$/, "Expected 6-digit rotating backup PIN");

  assert.equal(
    verifyQrOrPin({ weekNum: 2, secret, slot: minted.slot, sig: minted.sig, nowMs: t0 + 5_000 }).valid,
    true
  );
  assert.equal(
    verifyQrOrPin({
      weekNum: 2,
      secret,
      slot: minted.slot,
      sig: minted.sig,
      nowMs: t0 + QR_SLOT_SECONDS * 1000 + 10_000,
    }).valid,
    true
  );
  assert.equal(
    verifyQrOrPin({
      weekNum: 2,
      secret,
      slot: minted.slot,
      sig: minted.sig,
      nowMs: t0 + (QR_SLOT_SECONDS * 2 + 1) * 1000,
    }).valid,
    false
  );
  assert.equal(
    verifyQrOrPin({ weekNum: 3, secret, slot: minted.slot, sig: minted.sig, nowMs: t0 }).valid,
    false
  );
  assert.equal(
    verifyQrOrPin({ weekNum: 2, secret, pin: minted.pin, nowMs: t0 + 12_000 }).valid,
    true
  );
  assert.equal(
    verifyQrOrPin({ weekNum: 2, secret, pin: "999999", nowMs: t0 + 12_000 }).valid,
    false
  );
  // Ensure old 4-digit PINs are rejected
  assert.equal(
    verifyQrOrPin({ weekNum: 2, secret, pin: minted.pin.slice(0, 4), nowMs: t0 + 12_000 }).valid,
    false
  );

  // Verify QR parser for built-in camera scanner
  assert.deepEqual(
    parseAttendanceQr(`https://gdg.example/checkin?${minted.checkInQuery}`),
    { weekNum: 2, slot: minted.slot, sig: minted.sig }
  );
  assert.equal(parseAttendanceQr("https://random-wifi.example/login"), null);

  // 3. Mentor session token round-trip & Local Demo secret under production NODE_ENV
  const prevNodeEnv = process.env.NODE_ENV;
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";
  assert.ok(getQrSecret().length >= 16);
  (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;

  const mentorCookie = signMentorSession(t0);
  assert.equal(verifyMentorToken(mentorCookie, t0 + 60_000), true);
  assert.equal(verifyMentorToken(mentorCookie, t0 + 25 * 60 * 60 * 1000), false);
  assert.equal(verifyMentorToken("tampered.token", t0), false);

  // 4. End-to-end local store integration (session open, check-in, 1-device lock, unlisted add)
  const localStateFile = path.join(process.cwd(), "src", "data", ".local-attendance-state.json");
  if (fs.existsSync(localStateFile)) fs.unlinkSync(localStateFile);

  try {
    // Rejects self check-in while Week 2 session is closed
    const closedRes = await recordStudentCheckIn({
      weekNum: 2,
      studentIdInput: "ETS0056/18",
      deviceHash: "dev-phone-1",
      source: "qr",
    });
    assert.equal(closedRes.ok, false);
    if (!closedRes.ok) assert.equal(closedRes.code, "SESSION_CLOSED");

    // Open Week 2 session
    await setSessionOpenState(2, true);
    const okRes = await recordStudentCheckIn({
      weekNum: 2,
      studentIdInput: "0056/18",
      deviceHash: "dev-phone-1",
      source: "qr",
    });
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.alreadyCheckedIn, false);
      assert.equal(okRes.student.fullName, "Abenezer Biruk Miriye");
    }

    // Re-submitting same student on same phone returns idempotent alreadyCheckedIn=true
    const dupRes = await recordStudentCheckIn({
      weekNum: 2,
      studentIdInput: "ETS 0056/18",
      deviceHash: "dev-phone-1",
      source: "qr",
    });
    assert.equal(dupRes.ok, true);
    if (dupRes.ok) assert.equal(dupRes.alreadyCheckedIn, true);

    // Same device trying to check in a DIFFERENT student in Week 2 is blocked!
    const cheatRes = await recordStudentCheckIn({
      weekNum: 2,
      studentIdInput: "ETS0034/18",
      deviceHash: "dev-phone-1",
      source: "qr",
    });
    assert.equal(cheatRes.ok, false);
    if (!cheatRes.ok) assert.equal(cheatRes.code, "DEVICE_USED");

    // Unlisted student lookup fails cleanly, then succeeds after Mentor adds them
    const missingLookup = await lookupStudent("ETS 9999/18");
    assert.equal(missingLookup.match, null);

    const added = await addUnlistedStudent({
      fullName: "Walkin Test Student",
      studentId: "ets 9999/18",
      groupNum: 3,
      telegram: "@walkin",
      activeWeek: 2,
      markPresent: true,
    });
    assert.equal(added.student.fullName, "Walkin Test Student");
    assert.equal(added.student.studentId, "ETS9999/18");
    assert.equal(added.student.groupNum, 3);

    const stateW2 = await getMentorWeekState(2);
    assert.equal(stateW2.students.length, 157);
    const presentW2 = stateW2.students.filter((s) => s.present);
    assert.equal(presentW2.length, 2);

    // Manual undo check
    await setManualStudentAttendance(2, added.student.id, false);
    const stateAfterUndo = await getMentorWeekState(2);
    assert.equal(stateAfterUndo.students.filter((s) => s.present).length, 1);

    // Week 1 preserves all 77 seeded check-ins from Attendance Tracker
    const stateW1 = await getMentorWeekState(1);
    assert.equal(stateW1.students.filter((s) => s.present).length, 77);

    // autoSyncWeekIfDue safely skips when Google Sheets credentials are unset
    const autoSyncRes = await autoSyncWeekIfDue(2);
    assert.equal(autoSyncRes.configured, false);
    assert.equal(autoSyncRes.skipped, true);
    assert.equal(autoSyncRes.reason, "not_configured");
  } finally {
    if (fs.existsSync(localStateFile)) fs.unlinkSync(localStateFile);
  }

  console.log("All 156 roster, QR token, PIN, auth, auto-sync, and store integration assertions passed!");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
