import crypto from "crypto";
import type { NextRequest } from "next/server";
import { isSupabaseConfigured } from "./supabase";

export const MENTOR_COOKIE_NAME = "gdg_mentor_session";
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export function getQrSecret(): string {
  const secret = process.env.QR_SIGNING_SECRET?.trim();
  if (secret && secret.length >= 16) return secret;
  // Require an explicit signing secret when deployed with cloud backing (Supabase/Vercel);
  // keep Local Demo Mode runnable with `next build && next start` before .env.local exists.
  if (
    process.env.NODE_ENV === "production" &&
    (isSupabaseConfigured() || process.env.VERCEL === "1")
  ) {
    throw new Error("QR_SIGNING_SECRET (min 16 chars) must be set in production.");
  }
  return "gdg-aastu-local-dev-secret-change-me";
}

export function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return req.nextUrl.protocol === "https:";
}

export function getMentorPin(): string {
  return process.env.MENTOR_PIN?.trim() || "2026";
}

export function signMentorSession(nowMs = Date.now()): string {
  const secret = getQrSecret();
  const payload = String(nowMs);
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`mentor:${payload}`)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyMentorToken(token: string | undefined, nowMs = Date.now()): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [tsStr, sig] = parts;
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || ts <= 0 || nowMs - ts > SESSION_TTL_MS || ts - nowMs > 60_000) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", getQrSecret())
    .update(`mentor:${tsStr}`)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
