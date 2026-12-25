import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "crypto";
import { config } from "../config";

/**
 * Encryption at rest for chats and media (AES-256-GCM). The key never lives in
 * the database: MESSAGES_KEY (base64, 32 bytes) when set, otherwise derived
 * from JWT_ACCESS_SECRET. Format: version(1) | iv(12) | ciphertext | tag(16).
 * Don't change either secret without migrating: sealed data can't be read back.
 */
const VERSION = 1;

const key: Buffer = config.messagesKey
  ? Buffer.from(config.messagesKey, "base64")
  : Buffer.from(
      hkdfSync("sha256", config.jwt.accessSecret, "kayf", "messages-v1", 32),
    );
if (key.length !== 32)
  throw new Error("MESSAGES_KEY must be 32 bytes (base64)");

/** The same for the same key, and says nothing about it. */
export const sealCheck = () =>
  createHmac("sha256", key)
    .update("kayf-seal-check")
    .digest("hex")
    .slice(0, 16);

export function seal(plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, ct, c.getAuthTag()]);
}

export function open(sealed: Buffer): Buffer {
  if (sealed[0] !== VERSION) throw new Error("unknown sealed version");
  const iv = sealed.subarray(1, 13);
  const tag = sealed.subarray(sealed.length - 16);
  const d = createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([
    d.update(sealed.subarray(13, sealed.length - 16)),
    d.final(),
  ]);
}

export const sealJson = (v: unknown) => seal(Buffer.from(JSON.stringify(v)));
export const openJson = <T>(b: Buffer) => JSON.parse(open(b).toString()) as T;
