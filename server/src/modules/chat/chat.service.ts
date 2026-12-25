import { createPublicKey, verify as edVerify } from "crypto";
import { query, queryOne, transaction } from "../../db/pool";
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
} from "../../lib/http-error";
import { areFriends, isBlockedEitherWay } from "../social/social.service";
import { isOnline, notify } from "./chat.realtime";
import { notifyCall, notifyNewMessage } from "../push/push.service";

export interface SignedKey {
  id: string;
  key: string;
  signature: string;
}

interface DeviceRow {
  user_id: string;
  device_id: string;
  identity_key: string;
  signing_key: string;
  fallback_key_id: string | null;
  fallback_key: string | null;
  fallback_signature: string | null;
}

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const b64 = (s: string) =>
  Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");

/** Checks a device's Ed25519 signature (vodozemac uses unpadded base64). */
export function validSignature(
  signingKey: string,
  message: string,
  signature: string,
): boolean {
  try {
    const raw = b64(signingKey);
    const sig = b64(signature);
    if (raw.length !== 32 || sig.length !== 64) return false;
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
      format: "der",
      type: "spki",
    });
    return edVerify(null, Buffer.from(message), key, sig);
  } catch {
    return false;
  }
}

function checkKeys(signingKey: string, keys: SignedKey[]) {
  for (const k of keys) {
    if (!validSignature(signingKey, k.key, k.signature))
      throw badRequest("BAD_KEY_SIGNATURE");
  }
}

/** Both people must be friends, and neither may have blocked the other. */
export async function assertCanChat(me: string, other: string) {
  if (me === other) throw badRequest("CANNOT_CHAT_WITH_SELF");
  const blocks = await isBlockedEitherWay(me, other);
  if (blocks.byMe || blocks.byThem || !(await areFriends(me, other)))
    throw forbidden("NOT_FRIENDS");
}

// ---------- device + keys ----------

export async function registerDevice(
  me: string,
  input: {
    identityKey: string;
    signingKey: string;
    identitySignature: string;
    fallbackKey: SignedKey;
    oneTimeKeys: SignedKey[];
    takeover?: boolean;
  },
) {
  // The device proves it owns the signing key and binds it to the identity key.
  if (
    !validSignature(
      input.signingKey,
      input.identityKey,
      input.identitySignature,
    )
  )
    throw badRequest("BAD_KEY_SIGNATURE");
  checkKeys(input.signingKey, [input.fallbackKey, ...input.oneTimeKeys]);

  return transaction(async (db) => {
    const old = (
      await db.query<DeviceRow>(
        "SELECT * FROM chat_devices WHERE user_id = $1 FOR UPDATE",
        [me],
      )
    ).rows[0];
    const sameDevice =
      old &&
      old.identity_key === input.identityKey &&
      old.signing_key === input.signingKey;
    // Another phone already holds this account's chats: never switch silently
    // (two phones would keep stealing each other's messages). The app asks first.
    // (Apps before build 41 can't move chats any more: they must update.)
    if (old && !sameDevice && input.takeover !== true) {
      throw conflict("DEVICE_IN_USE");
    }
    let deviceId: string;
    if (sameDevice) {
      deviceId = old.device_id;
      await db.query(
        `UPDATE chat_devices SET fallback_key_id = $2, fallback_key = $3, fallback_signature = $4, updated_at = now()
          WHERE user_id = $1`,
        [
          me,
          input.fallbackKey.id,
          input.fallbackKey.key,
          input.fallbackKey.signature,
        ],
      );
    } else {
      // A new phone (or reinstall): old keys and undeliverable ciphertext go.
      await db.query("DELETE FROM chat_one_time_keys WHERE user_id = $1", [me]);
      await db.query("DELETE FROM chat_messages WHERE recipient_id = $1", [me]);
      const row = await db.query<{ device_id: string }>(
        `INSERT INTO chat_devices (user_id, device_id, identity_key, signing_key, fallback_key_id, fallback_key, fallback_signature)
         VALUES ($1, gen_random_uuid(), $2, $3, $4, $5, $6)
         ON CONFLICT (user_id) DO UPDATE SET device_id = gen_random_uuid(), identity_key = $2, signing_key = $3,
           fallback_key_id = $4, fallback_key = $5, fallback_signature = $6, updated_at = now()
         RETURNING device_id`,
        [
          me,
          input.identityKey,
          input.signingKey,
          input.fallbackKey.id,
          input.fallbackKey.key,
          input.fallbackKey.signature,
        ],
      );
      deviceId = row.rows[0]!.device_id;
    }
    for (const k of input.oneTimeKeys) {
      await db.query(
        `INSERT INTO chat_one_time_keys (user_id, device_id, key_id, public_key, signature)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [me, deviceId, k.id, k.key, k.signature],
      );
    }
    return { deviceId, changed: !sameDevice };
  });
}

/** The phone asking is still the account's chat phone (see X-Chat-Device). */
export async function assertCurrentDevice(me: string, deviceId: string) {
  const d = await queryOne<{ device_id: string }>(
    "SELECT device_id FROM chat_devices WHERE user_id = $1",
    [me],
  );
  if (d && d.device_id !== deviceId) throw conflict("NOT_THIS_DEVICE");
}

async function myDevice(me: string) {
  const d = await queryOne<DeviceRow>(
    "SELECT * FROM chat_devices WHERE user_id = $1",
    [me],
  );
  if (!d) throw conflict("NO_DEVICE");
  return d;
}

export async function addOneTimeKeys(
  me: string,
  deviceId: string,
  keys: SignedKey[],
) {
  const d = await myDevice(me);
  if (d.device_id !== deviceId) throw conflict("DEVICE_CHANGED");
  checkKeys(d.signing_key, keys);
  for (const k of keys) {
    await query(
      `INSERT INTO chat_one_time_keys (user_id, device_id, key_id, public_key, signature)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [me, deviceId, k.id, k.key, k.signature],
    );
  }
  return keyCount(me);
}

export async function keyCount(me: string) {
  const r = await queryOne<{ n: string }>(
    "SELECT count(*) AS n FROM chat_one_time_keys WHERE user_id = $1",
    [me],
  );
  return { oneTimeKeys: Number(r?.n ?? 0) };
}

/** Public keys of a friend's device; one one-time key is used up (or the fallback key). */
export async function claimKeys(me: string, friendId: string) {
  await assertCanChat(me, friendId);
  const d = await queryOne<DeviceRow>(
    "SELECT * FROM chat_devices WHERE user_id = $1",
    [friendId],
  );
  if (!d) throw notFound("NO_DEVICE"); // they haven't opened the chat screen yet
  const otk = await queryOne<{
    key_id: string;
    public_key: string;
    signature: string;
  }>(
    `DELETE FROM chat_one_time_keys WHERE id = (
       SELECT id FROM chat_one_time_keys WHERE user_id = $1 AND device_id = $2 ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
     ) RETURNING key_id, public_key, signature`,
    [friendId, d.device_id],
  );
  const oneTimeKey = otk
    ? {
        id: otk.key_id,
        key: otk.public_key,
        signature: otk.signature,
        fallback: false,
      }
    : {
        id: d.fallback_key_id!,
        key: d.fallback_key!,
        signature: d.fallback_signature!,
        fallback: true,
      };
  if (!oneTimeKey.key) throw notFound("NO_KEYS");
  return {
    userId: friendId,
    deviceId: d.device_id,
    identityKey: d.identity_key,
    signingKey: d.signing_key,
    oneTimeKey,
  };
}

/** Current identity of a friend's device (to detect a changed safety code). */
export async function friendDevice(me: string, friendId: string) {
  await assertCanChat(me, friendId);
  const d = await queryOne<DeviceRow>(
    "SELECT * FROM chat_devices WHERE user_id = $1",
    [friendId],
  );
  if (!d) throw notFound("NO_DEVICE");
  return {
    userId: friendId,
    deviceId: d.device_id,
    identityKey: d.identity_key,
    signingKey: d.signing_key,
  };
}

// ---------- mailbox ----------

export async function send(
  me: string,
  input: {
    to: string;
    deviceId: string;
    clientId: string;
    kind: number;
    body: string;
    notify?: boolean | "call";
  },
) {
  await assertCanChat(me, input.to);
  const mine = await myDevice(me);
  const theirs = await queryOne<{ device_id: string }>(
    "SELECT device_id FROM chat_devices WHERE user_id = $1",
    [input.to],
  );
  if (!theirs) throw notFound("NO_DEVICE");
  // Encrypted for an old phone of theirs: the client must fetch the new keys.
  if (theirs.device_id !== input.deviceId) throw conflict("DEVICE_CHANGED");

  const row = await queryOne<{ id: string; created_at: string }>(
    `INSERT INTO chat_messages (sender_id, recipient_id, recipient_device, sender_device, sender_identity_key, client_id, kind, body)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (sender_id, client_id) DO NOTHING
     RETURNING id, created_at`,
    [
      me,
      input.to,
      input.deviceId,
      mine.device_id,
      mine.identity_key,
      input.clientId,
      input.kind,
      input.body,
    ],
  );
  if (row) {
    notify(input.to, { type: "message" });
    // Not in the app right now: a "new message from X" notification instead.
    if (input.notify === "call") {
      // Calls ring even when the chat is muted (like Telegram); the app may be
      // open but paused in the background, so always send it.
      void notifyCall(me, input.to, {}).catch((e) =>
        console.error("push failed:", (e as Error).message),
      );
    } else if (input.notify && !isOnline(input.to)) {
      void notifyNewMessage(me, input.to).catch((e) =>
        console.error("push failed:", (e as Error).message),
      );
    }
  }
  // A retry of an already-stored message is fine: same result for the sender.
  return { stored: true, duplicate: !row };
}

export async function inbox(me: string) {
  const d = await myDevice(me);
  const rows = await query<{
    id: string;
    sender_id: string;
    sender_device: string;
    sender_identity_key: string;
    client_id: string;
    kind: number;
    body: string;
    created_at: string;
  }>(
    `SELECT id, sender_id, sender_device, sender_identity_key, client_id, kind, body, created_at
       FROM chat_messages WHERE recipient_id = $1 AND recipient_device = $2
      ORDER BY created_at, id LIMIT 200`,
    [me, d.device_id],
  );
  return {
    messages: rows.map((r) => ({
      id: r.id,
      from: r.sender_id,
      fromDevice: r.sender_device,
      fromIdentityKey: r.sender_identity_key,
      clientId: r.client_id,
      kind: r.kind,
      body: r.body,
      sentAt: r.created_at,
    })),
  };
}

/** The device has stored these messages: delete them and tell the senders (✓✓). */
export async function ack(me: string, ids: string[]) {
  if (ids.length === 0) return { acked: 0 };
  const removed = await query<{ sender_id: string; client_id: string }>(
    "DELETE FROM chat_messages WHERE recipient_id = $1 AND id = ANY($2::uuid[]) RETURNING sender_id, client_id",
    [me, ids],
  );
  for (const r of removed) {
    await query(
      "INSERT INTO chat_receipts (user_id, peer_id, client_id) VALUES ($1, $2, $3)",
      [r.sender_id, me, r.client_id],
    );
  }
  for (const sender of new Set(removed.map((r) => r.sender_id)))
    notify(sender, { type: "receipt" });
  return { acked: removed.length };
}

export async function receipts(me: string) {
  const rows = await query<{
    id: string;
    peer_id: string;
    client_id: string;
    created_at: string;
  }>(
    "SELECT id, peer_id, client_id, created_at FROM chat_receipts WHERE user_id = $1 ORDER BY id LIMIT 500",
    [me],
  );
  return {
    receipts: rows.map((r) => ({
      id: Number(r.id),
      peer: r.peer_id,
      clientId: r.client_id,
      at: r.created_at,
    })),
  };
}

export async function ackReceipts(me: string, upTo: number) {
  await query("DELETE FROM chat_receipts WHERE user_id = $1 AND id <= $2", [
    me,
    upTo,
  ]);
}

/** Typing indicator: relayed live to a friend who is online, never stored. */
export async function typing(me: string, to: string) {
  await assertCanChat(me, to);
  notify(to, { type: "typing", from: me });
}

/** Ciphertext nobody picked up for 30 days is deleted. */
export async function purgeOld() {
  await query(
    "DELETE FROM chat_messages WHERE created_at < now() - interval '30 days'",
  );
  await query(
    "DELETE FROM chat_files WHERE created_at < now() - interval '30 days'",
  );
  await query(
    "DELETE FROM chat_receipts WHERE created_at < now() - interval '30 days'",
  );
}
