import { NextRequest, NextResponse } from "next/server";
import { getQrSecret } from "@/lib/mentor-auth";
import { isMentorAuthenticated } from "@/lib/mentor-cookies";
import { mintQrPayload } from "@/lib/qr-token";
import { setSessionOpenState } from "@/lib/store";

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
    const sessions = await setSessionOpenState(weekNum, Boolean(body.isOpen));
    const qr = mintQrPayload(weekNum, getQrSecret());
    return NextResponse.json({ sessions, qr });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update session.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
