import crypto from "crypto";

export const QR_SLOT_SECONDS = 20;
export const QR_GRACE_SLOTS = 1; // Accept current slot or immediately previous slot (up to ~40s total)

function signRaw(secret: string, payload: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url")
    .slice(0, 16);
}

function pinForSlot(secret: string, weekNum: number, slot: number): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`pin:${weekNum}:${slot}`)
    .digest();
  const num = digest.readUInt32BE(0) % 1_000_000;
  return String(num).padStart(6, "0");
}

export function getSlotInfo(nowMs = Date.now()) {
  const slotMs = QR_SLOT_SECONDS * 1000;
  const slot = Math.floor(nowMs / slotMs);
  const nextFlipAtMs = (slot + 1) * slotMs;
  const remainingMs = Math.max(0, nextFlipAtMs - nowMs);
  return { slot, remainingMs, slotSeconds: QR_SLOT_SECONDS };
}

export interface MintedQrPayload {
  weekNum: number;
  slot: number;
  sig: string;
  pin: string;
  remainingMs: number;
  slotSeconds: number;
  checkInQuery: string;
}

export function mintQrPayload(
  weekNum: number,
  secret: string,
  nowMs = Date.now()
): MintedQrPayload {
  const { slot, remainingMs, slotSeconds } = getSlotInfo(nowMs);
  const sig = signRaw(secret, `${weekNum}:${slot}`);
  const pin = pinForSlot(secret, weekNum, slot);
  const checkInQuery = `w=${weekNum}&s=${slot}&sig=${encodeURIComponent(sig)}`;
  return { weekNum, slot, sig, pin, remainingMs, slotSeconds, checkInQuery };
}

export interface VerifyResult {
  valid: boolean;
  reason?: string;
}

export function verifyQrOrPin(params: {
  weekNum: number;
  secret: string;
  slot?: number;
  sig?: string;
  pin?: string;
  nowMs?: number;
}): VerifyResult {
  const { weekNum, secret, slot, sig, pin, nowMs = Date.now() } = params;
  if (!Number.isInteger(weekNum) || weekNum < 1 || weekNum > 11) {
    return { valid: false, reason: "Invalid week number." };
  }

  const currentSlot = Math.floor(nowMs / (QR_SLOT_SECONDS * 1000));
  const allowedSlots: number[] = [];
  for (let delta = 0; delta <= QR_GRACE_SLOTS; delta++) {
    allowedSlots.push(currentSlot - delta);
  }

  // Path 1: Scanned QR signature verification
  if (typeof sig === "string" && sig.length > 0 && typeof slot === "number" && Number.isInteger(slot)) {
    if (!allowedSlots.includes(slot)) {
      return { valid: false, reason: "QR code expired. Please scan the live code on the screen." };
    }
    const expected = signRaw(secret, `${weekNum}:${slot}`);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { valid: true };
    }
    return { valid: false, reason: "Invalid QR signature." };
  }

  // Path 2: 6-digit rotating backup PIN
  if (typeof pin === "string" && /^\d{6}$/.test(pin.trim())) {
    const cleanPin = pin.trim();
    for (const s of allowedSlots) {
      const expectedPin = pinForSlot(secret, weekNum, s);
      if (crypto.timingSafeEqual(Buffer.from(cleanPin), Buffer.from(expectedPin))) {
        return { valid: true };
      }
    }
    return { valid: false, reason: "Backup PIN expired or incorrect. Check the live code on screen." };
  }

  return { valid: false, reason: "Scan the live QR code or enter the 6-digit code shown in class." };
}
