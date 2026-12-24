import { NextRequest, NextResponse } from "next/server";
import { getQrSecret } from "@/lib/mentor-auth";
import { isMentorAuthenticated } from "@/lib/mentor-cookies";
import { mintQrPayload } from "@/lib/qr-token";
import { isSheetsConfigured } from "@/lib/sheets-sync";
import { autoSyncWeekIfDue, setSessionOpenState } from "@/lib/store";

export async function POST(req: NextRequest) {
  if (!(await isMentorAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as { weekNum?: number; isOpen?: boolean };
    const weekNum = Number(body.weekNum);
    if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 11) {
      return NextResponse.json({ error: "Week must be between 1 and 11." }, { status: 400 });
    }
    const isOpen = Boolean(body.isOpen);
    const sessions = await setSessionOpenState(weekNum, isOpen);
    const qr = mintQrPayload(weekNum, getQrSecret());

    let autoSynced = false;
    let syncedCount = 0;
    let syncError: string | undefined;

    if (!isOpen && isSheetsConfigured()) {
      try {
        const syncRes = await autoSyncWeekIfDue(weekNum, { force: true });
        autoSynced = syncRes.configured && !syncRes.skipped;
        syncedCount = syncRes.syncedCount;
      } catch (err) {
        syncError = err instanceof Error ? err.message : "Auto-sync to Google Sheet failed.";
        console.error("[auto-sync] close session sync failed:", err);
      }
    }

    return NextResponse.json({ sessions, qr, autoSynced, syncedCount, syncError });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update session.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
