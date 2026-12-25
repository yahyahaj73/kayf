import * as SQLite from 'expo-sqlite';
import { gcm } from '@noble/ciphers/aes.js';
import * as SecureStore from 'expo-secure-store';
import { fromBase64, randomBytes, toBase64 } from '@/crypto/random';

/**
 * Encrypted on-device storage for chats (Android).
 *
 * SQLite holds every value encrypted with AES-256-GCM; the 32-byte key lives
 * in the Android Keystore-backed secure store and never leaves the phone.
 * One database per account, so two accounts on one phone never mix.
 */
export interface KV {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  list<T>(prefix: string): Promise<{ key: string; value: T }[]>;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

async function dbKey(userId: string): Promise<Uint8Array> {
  const name = `kayf.chat.key.${userId}`;
  const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
  const existing = await SecureStore.getItemAsync(name, opts);
  if (existing) return fromBase64(existing);
  const fresh = randomBytes(32);
  await SecureStore.setItemAsync(name, toBase64(fresh), opts);
  return fresh;
}

export async function openKV(userId: string): Promise<KV> {
  const key = await dbKey(userId);
  const db = await SQLite.openDatabaseAsync(`kayf-chat-${userId}.db`);
  await db.execAsync(
    'PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL);',
  );

  const seal = (value: unknown) => {
    const nonce = randomBytes(12);
    const ct = gcm(key, nonce).encrypt(enc.encode(JSON.stringify(value)));
    const out = new Uint8Array(12 + ct.length);
    out.set(nonce);
    out.set(ct, 12);
    return toBase64(out);
  };
  const open = <T>(stored: string): T => {
    const raw = fromBase64(stored);
    return JSON.parse(dec.decode(gcm(key, raw.subarray(0, 12)).decrypt(raw.subarray(12)))) as T;
  };

  return {
    async get<T>(k: string) {
      const row = await db.getFirstAsync<{ v: string }>('SELECT v FROM kv WHERE k = ?', k);
      return row ? open<T>(row.v) : null;
    },
    async set(k, value) {
      await db.runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', k, seal(value));
    },
    async del(k) {
      await db.runAsync('DELETE FROM kv WHERE k = ?', k);
    },
    async list<T>(prefix: string) {
      const rows = await db.getAllAsync<{ k: string; v: string }>(
        'SELECT k, v FROM kv WHERE k >= ? AND k < ? ORDER BY k',
        prefix,
        prefix + '\uffff',
      );
      return rows.map((r) => ({ key: r.k, value: open<T>(r.v) }));
    },
  };
}
