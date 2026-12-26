import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * «رفض» on the lock screen: the phone isn't signed in at that moment (the app
 * may not even be running), so each ring carries a one-time secret that can do
 * exactly two things for that person and that call: say «it rings here» and
 * decline it.
 */
const LIFE_MS = 60_000;
const secrets = new Map<
  string,
  {
    userId: string;
    secret: Buffer;
    at: number;
    decline: () => void;
    ringing?: () => void;
  }
>();

setInterval(() => {
  for (const [k, s] of secrets)
    if (Date.now() - s.at > LIFE_MS) secrets.delete(k);
}, 30_000).unref();

const key = (callId: string, userId: string) => `${callId}:${userId}`;

export function declineSecret(
  callId: string,
  userId: string,
  decline: () => void,
  ringing?: () => void,
) {
  const secret = randomBytes(24);
  secrets.set(key(callId, userId), {
    userId,
    secret,
    at: Date.now(),
    decline,
    ringing,
  });
  return `${userId}.${secret.toString("base64url")}`;
}

function find(callId: string, token: string) {
  const [userId = "", raw = ""] = token.split(".");
  const s = secrets.get(key(callId, userId));
  const given = Buffer.from(raw, "base64url");
  if (
    !s ||
    Date.now() - s.at > LIFE_MS ||
    given.length !== s.secret.length ||
    !timingSafeEqual(given, s.secret)
  )
    return null;
  return s;
}

/** False = unknown, used or too old. */
export function declineWith(callId: string, token: string): boolean {
  const s = find(callId, token);
  if (!s) return false;
  secrets.delete(key(callId, s.userId));
  s.decline();
  return true;
}

/** The phone rings with the app closed: the caller sees «يرن…» (once per ring). */
export function ringingWith(callId: string, token: string): boolean {
  const s = find(callId, token);
  if (!s) return false;
  s.ringing?.();
  s.ringing = undefined;
  return true;
}
