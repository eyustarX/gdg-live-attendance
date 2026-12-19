import { NextRequest, NextResponse } from "next/server";
import { isMentorAuthenticated } from "@/lib/mentor-cookies";
import { addUnlistedStudent } from "@/lib/store";

export async function POST(req: NextRequest) {
  if (!(await isMentorAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = (await req.json()) as {
      fullName?: string;
      studentId?: string;
      groupNum?: number;
      telegram?: string;
      phone?: string;
      activeWeek?: number;
      markPresent?: boolean;
    };

    const fullName = String(body.fullName || "").trim();
    const studentId = String(body.studentId || "").trim();
    const groupNum = Number(body.groupNum);
    const activeWeek = body.activeWeek ? Number(body.activeWeek) : undefined;

    if (!fullName || !studentId || !Number.isInteger(groupNum) || groupNum < 1 || groupNum > 5) {
      return NextResponse.json(
        { error: "Full Name, Student ID, and Group (1-5) are required." },
        { status: 400 }
      );
    }

    const res = await addUnlistedStudent({
      fullName,
      studentId,
      groupNum,
      telegram: body.telegram,
      phone: body.phone,
      activeWeek,
      markPresent: body.markPresent !== false,
    });

    return NextResponse.json(res, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to add student.";
    const status = msg.includes("already exists") ? 409 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
