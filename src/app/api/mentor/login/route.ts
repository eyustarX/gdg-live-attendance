import { NextRequest, NextResponse } from "next/server";
import {
  getMentorPin,
  isHttpsRequest,
  MENTOR_COOKIE_NAME,
  signMentorSession,
} from "@/lib/mentor-auth";
import { isMentorAuthenticated } from "@/lib/mentor-cookies";

export async function GET() {
  return NextResponse.json({ authenticated: await isMentorAuthenticated() });
}

export async function POST(req: NextRequest) {
  let body: { pin?: string };
  try {
    body = (await req.json()) as { pin?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const provided = String(body?.pin || "").trim();
    if (!provided || provided !== getMentorPin()) {
      return NextResponse.json({ error: "Incorrect mentor PIN." }, { status: 401 });
    }
    const token = signMentorSession();
    const res = NextResponse.json({ authenticated: true });
    res.cookies.set(MENTOR_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttpsRequest(req),
      path: "/",
      maxAge: 60 * 60 * 24,
    });
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Mentor login failed.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(MENTOR_COOKIE_NAME);
  return res;
}
