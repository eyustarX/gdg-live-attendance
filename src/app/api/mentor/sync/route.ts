import { NextRequest, NextResponse } from "next/server";
import { isMentorAuthenticated } from "@/lib/mentor-cookies";
import { syncWeekAttendance } from "@/lib/store";

export async function POST(req: NextRequest) {
  if (!(await isMentorAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as { weekNum?: number };
    const weekNum = Number(body.weekNum);
    if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 11) {
      return NextResponse.json({ error: "Invalid week number." }, { status: 400 });
    }
    const result = await syncWeekAttendance(weekNum);
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to sync to Google Sheet.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
