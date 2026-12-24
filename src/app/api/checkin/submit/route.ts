import crypto from "crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { getQrSecret, isHttpsRequest } from "@/lib/mentor-auth";
import { verifyQrOrPin } from "@/lib/qr-token";
import { isSheetsConfigured } from "@/lib/sheets-sync";
import { autoSyncWeekIfDue, getActiveOpenSession, recordStudentCheckIn } from "@/lib/store";

const DEVICE_COOKIE_PREFIX = "gdg_dev_id";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      weekNum?: number;
      slot?: number;
      sig?: string;
      pin?: string;
      studentIdInput?: string;
      deviceId?: string;
    };

    const studentIdInput = String(body.studentIdInput || "").trim();
    if (!studentIdInput) {
      return NextResponse.json({ error: "Please enter your Student ID." }, { status: 400 });
    }

    let weekNum = Number(body.weekNum);
    if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 11) {
      const openSess = await getActiveOpenSession();
      if (!openSess) {
        return NextResponse.json(
          { error: "No attendance session is currently open." },
          { status: 403 }
        );
      }
      weekNum = openSess.weekNum;
    }

    const secret = getQrSecret();
    const check = verifyQrOrPin({
      weekNum,
      secret,
      slot: typeof body.slot === "number" ? body.slot : Number(body.slot),
      sig: body.sig,
      pin: body.pin,
    });

    if (!check.valid) {
      return NextResponse.json({ error: check.reason || "Verification failed." }, { status: 403 });
    }

    // Bind device hash from persistent cookie or client deviceId (avoids false conflicts behind shared hall Wi-Fi IP)
    let rawDevice = req.cookies.get(DEVICE_COOKIE_PREFIX)?.value || body.deviceId?.trim();
    const shouldSetDeviceCookie = !req.cookies.get(DEVICE_COOKIE_PREFIX)?.value;
    if (!rawDevice || rawDevice.length < 8) {
      rawDevice = crypto.randomUUID();
    }

    const deviceHash = crypto
      .createHmac("sha256", secret)
      .update(`dev:${rawDevice}`)
      .digest("hex");

    const source = body.sig ? "qr" : "pin";
    const result = await recordStudentCheckIn({
      weekNum,
      studentIdInput,
      deviceHash,
      source,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.message, code: result.code },
        { status: result.status }
      );
    }

    if (!result.alreadyCheckedIn && isSheetsConfigured()) {
      after(async () => {
        try {
          await autoSyncWeekIfDue(weekNum);
        } catch (err) {
          console.error("[auto-sync] check-in background sync failed:", err);
        }
      });
    }

    const res = NextResponse.json({
      ok: true,
      weekNum,
      alreadyCheckedIn: result.alreadyCheckedIn,
      student: {
        fullName: result.student.fullName,
        studentId: result.student.studentId,
        groupNum: result.student.groupNum,
      },
      checkedInAt: new Date().toISOString(),
    });

    if (shouldSetDeviceCookie) {
      res.cookies.set(DEVICE_COOKIE_PREFIX, rawDevice, {
        httpOnly: true,
        sameSite: "lax",
        secure: isHttpsRequest(req),
        path: "/",
        maxAge: 60 * 60 * 24 * 120,
      });
    }
    return res;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to submit check-in.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
