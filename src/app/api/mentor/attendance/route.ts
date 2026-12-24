import { after, NextRequest, NextResponse } from "next/server";
import { isMentorAuthenticated } from "@/lib/mentor-cookies";
import { isSheetsConfigured } from "@/lib/sheets-sync";
import { autoSyncWeekIfDue, setManualStudentAttendance } from "@/lib/store";

export async function POST(req: NextRequest) {
  if (!(await isMentorAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as {
      weekNum?: number;
      studentIdFk?: string;
      present?: boolean;
    };
    const weekNum = Number(body.weekNum);
    if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 11 || !body.studentIdFk) {
      return NextResponse.json({ error: "Invalid attendance update payload." }, { status: 400 });
    }
    const present = Boolean(body.present);
    await setManualStudentAttendance(weekNum, body.studentIdFk, present);
    if (present && isSheetsConfigured()) {
      after(async () => {
        try {
          await autoSyncWeekIfDue(weekNum);
        } catch (err) {
          console.error("[auto-sync] manual attendance background sync failed:", err);
        }
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update student attendance.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
