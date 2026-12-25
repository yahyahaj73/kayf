import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * «رفض» on the lock screen: the phone isn't signed in at that moment (the app
 * may not even be running), so each ring carries a one-time secret that can do
 * exactly one thing: decline that call for that person.
 */
const LIFE_MS = 60_000;
const secrets = new Map<
  string,
  { userId: string; secret: Buffer; at: number; decline: () => void }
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
) {
  const secret = randomBytes(24);
  secrets.set(key(callId, userId), {
    userId,
    secret,
    at: Date.now(),
    decline,
  });
  return `${userId}.${secret.toString("base64url")}`;
}

/** False = unknown, used or too old. */
export function declineWith(callId: string, token: string): boolean {
  const [userId = "", raw = ""] = token.split(".");
  const s = secrets.get(key(callId, userId));
  const given = Buffer.from(raw, "base64url");
  if (
    !s ||
    Date.now() - s.at > LIFE_MS ||
    given.length !== s.secret.length ||
    !timingSafeEqual(given, s.secret)
  )
    return false;
  secrets.delete(key(callId, userId));
  s.decline();
  return true;
}
