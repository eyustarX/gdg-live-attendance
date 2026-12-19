import { NextRequest, NextResponse } from "next/server";
import { getQrSecret } from "@/lib/mentor-auth";
import { isMentorAuthenticated } from "@/lib/mentor-cookies";
import { mintQrPayload } from "@/lib/qr-token";
import { getMentorWeekState } from "@/lib/store";

export async function GET(req: NextRequest) {
  if (!(await isMentorAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const weekParam = Number(req.nextUrl.searchParams.get("week") || "1");
  const weekNum = Number.isInteger(weekParam) && weekParam >= 1 && weekParam <= 11 ? weekParam : 1;

  const state = await getMentorWeekState(weekNum);
  const qr = mintQrPayload(weekNum, getQrSecret());

  return NextResponse.json({
    ...state,
    qr,
    realtimeEnabled: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ),
  });
}
