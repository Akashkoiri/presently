import crypto from "crypto";

export const KIOSK_WINDOW_SECONDS = 30;

export function generateKioskSecret(): string {
  return crypto.randomBytes(24).toString("hex");
}

function signPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

/**
 * Generates a rotating HMAC-signed QR token for a reception kiosk.
 * Format: <officeId>.<window>.<signature>
 */
export function createKioskToken(
  officeId: string,
  secret: string,
  nowMs: number = Date.now()
): { token: string; expiresAt: string; windowSeconds: number; window: number } {
  const window = Math.floor(nowMs / 1000 / KIOSK_WINDOW_SECONDS);
  const payload = `${officeId}.${window}`;
  const sig = signPayload(payload, secret);
  const expiresAt = new Date(
    (window + 1) * KIOSK_WINDOW_SECONDS * 1000
  ).toISOString();

  return {
    token: `${payload}.${sig}`,
    expiresAt,
    windowSeconds: KIOSK_WINDOW_SECONDS,
    window,
  };
}

export function parseKioskToken(token: string): {
  officeId: string;
  window: number;
  signature: string;
} | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [officeId, windowStr, signature] = parts;
  if (!officeId || !signature || !/^\d+$/.test(windowStr)) return null;
  const window = Number(windowStr);
  if (!Number.isSafeInteger(window)) return null;
  return { officeId, window, signature };
}

/**
 * Verifies a rotating QR token against the current and previous 30s window
 * to tolerate small clock drift and scanning latency.
 */
export function verifyKioskToken(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
  expectedOfficeId?: string
): { valid: true; officeId: string; window: number } | { valid: false; reason: string } {
  const parsed = parseKioskToken(token);
  if (!parsed) {
    return { valid: false, reason: "Invalid QR code format." };
  }

  if (expectedOfficeId && parsed.officeId !== expectedOfficeId) {
    return { valid: false, reason: "QR code does not match this office." };
  }

  const currentWindow = Math.floor(nowMs / 1000 / KIOSK_WINDOW_SECONDS);
  if (parsed.window > currentWindow || parsed.window < currentWindow - 1) {
    return {
      valid: false,
      reason: "This QR code has expired. Please scan the live code on the reception screen.",
    };
  }

  const expected = signPayload(`${parsed.officeId}.${parsed.window}`, secret);
  const a = Buffer.from(parsed.signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Invalid or tampered QR code signature." };
  }

  return { valid: true, officeId: parsed.officeId, window: parsed.window };
}

/**
 * Timing-safe comparison for reception display keys.
 */
export function verifyKioskDisplayKey(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
