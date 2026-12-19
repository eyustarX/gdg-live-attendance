import { NextRequest, NextResponse } from "next/server";
import { getActiveOpenSession, lookupStudent } from "@/lib/store";

export async function GET(req: NextRequest) {
  try {
    const sid = req.nextUrl.searchParams.get("sid") || "";
    const activeSession = await getActiveOpenSession();

    if (!sid.trim()) {
      return NextResponse.json({
        activeSession,
        student: null,
        ambiguous: false,
      });
    }

    const { match, ambiguous } = await lookupStudent(sid);
    return NextResponse.json({
      activeSession,
      ambiguous,
      student: match
        ? {
            fullName: match.fullName,
            studentId: match.studentId,
            groupNum: match.groupNum,
          }
        : null,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Lookup error.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
