import { gcm } from '@noble/ciphers/aes.js';
import { scrypt } from '@noble/hashes/scrypt.js';
import { ApiError, getAccessToken } from '@/api/client';
import { API_URL } from '@/config';
import { fromBase64, randomBytes, toBase64 } from '@/crypto/random';
import { readMedia } from '../media/storage';
import { downloadBackup, uploadBackup } from '../media/transfer';
import { KV } from '../kv';
import { Memory, MemoryStore } from './memories';

/**
 * «النسخ الاحتياطي»: an encrypted copy of my chats (text and
 * settings), wallpapers and «ذكرياتي», on the server once a day and as a file
 * the user can keep. The key comes from the backup password (scrypt) and is
 * kept only on this phone; the server cannot read the copy.
 * Not included: the encryption keys of this device (a new phone gets new ones,
 * friends' apps set up new sessions by themselves) and chat media files.
 */
const MAGIC = new TextEncoder().encode('KAYFBK1');
const KEY_SLOT = 'backup:key';
const LAST_SLOT = 'backup:last';
const DAY = 24 * 3_600_000;
/** Kept: chats, conversation list, chat settings, wallpapers, names, memories. */
const PREFIXES = ['conv:', 'msg:', 'set:', 'wall:', 'friends:', 'mem:', 'plist:'];

interface Saved {
  salt: string;
  key: string;
}
interface Content {
  v: 1;
  at: number;
  kv: [string, unknown][];
  memories: { m: Omit<Memory, 'local'>; data: string }[];
}

export const deriveKey = (password: string, salt: Uint8Array) =>
  scrypt(new TextEncoder().encode(password), salt, { N: 2 ** 15, r: 8, p: 1, dkLen: 32 });

function seal(key: Uint8Array, salt: Uint8Array, plain: Uint8Array) {
  const iv = randomBytes(12);
  const cipher = gcm(key, iv).encrypt(plain);
  const out = new Uint8Array(MAGIC.length + 16 + 12 + cipher.length);
  out.set(MAGIC, 0);
  out.set(salt, MAGIC.length);
  out.set(iv, MAGIC.length + 16);
  out.set(cipher, MAGIC.length + 28);
  return out;
}

/** Throws BAD_BACKUP_PASSWORD when the password is wrong (GCM check fails). */
export function openBackup(
  blob: Uint8Array,
  password: string,
): { content: Content; salt: Uint8Array; key: Uint8Array } {
  if (blob.length < MAGIC.length + 28 || !MAGIC.every((b, i) => blob[i] === b)) throw new ApiError(400, 'BAD_BACKUP');
  const salt = blob.slice(MAGIC.length, MAGIC.length + 16);
  const iv = blob.slice(MAGIC.length + 16, MAGIC.length + 28);
  const key = deriveKey(password, salt);
  let plain: Uint8Array;
  try {
    plain = gcm(key, iv).decrypt(blob.slice(MAGIC.length + 28));
  } catch {
    throw new ApiError(400, 'BAD_BACKUP_PASSWORD');
  }
  return { content: JSON.parse(new TextDecoder().decode(plain)) as Content, salt, key };
}

const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });

export class BackupManager {
  running = false;

  constructor(
    private readonly kv: KV,
    private readonly memories: MemoryStore,
    private readonly changed: () => void,
  ) {}

  async enabled() {
    return !!(await this.kv.get<Saved>(KEY_SLOT));
  }

  async lastAt() {
    return (await this.kv.get<number>(LAST_SLOT)) ?? null;
  }

  /** Turn on backups with a new password (≥ 8 characters). */
  async setPassword(password: string) {
    const salt = randomBytes(16);
    const key = deriveKey(password, salt);
    await this.kv.set(KEY_SLOT, { salt: toBase64(salt), key: toBase64(key) } satisfies Saved);
  }

  /** Builds the encrypted file (same bytes as the server copy). */
  async build(): Promise<Uint8Array> {
    const saved = await this.kv.get<Saved>(KEY_SLOT);
    if (!saved) throw new ApiError(400, 'NO_BACKUP_PASSWORD');
    const kv: [string, unknown][] = [];
    for (const p of PREFIXES) for (const { key, value } of await this.kv.list(p)) kv.push([key, value]);
    const memories: Content['memories'] = [];
    for (const m of this.memories.list()) {
      const bytes = await readMedia(m.local).catch(() => null);
      if (!bytes) continue;
      const { local: _local, ...rest } = m;
      memories.push({ m: rest, data: toBase64(bytes) });
    }
    const content: Content = { v: 1, at: Date.now(), kv, memories };
    const plain = new TextEncoder().encode(JSON.stringify(content));
    return seal(fromBase64(saved.key), fromBase64(saved.salt), plain);
  }

  /** «نسخ احتياطي الآن» (also run once a day when the app opens). */
  async upload(): Promise<{ size: number }> {
    if (this.running) throw new ApiError(409, 'BACKUP_RUNNING');
    this.running = true;
    this.changed();
    try {
      const blob = await this.build();
      await uploadBackup(blob);
      await this.kv.set(LAST_SLOT, Date.now());
      return { size: blob.length };
    } finally {
      this.running = false;
      this.changed();
    }
  }

  async daily() {
    if (!(await this.enabled())) return;
    const last = await this.lastAt();
    if (last && Date.now() - last < DAY) return;
    await this.upload().catch(() => undefined);
  }

  async disable() {
    await this.kv.del(KEY_SLOT);
    await this.kv.del(LAST_SLOT);
    await fetch(`${API_URL}/api/backup`, { method: 'DELETE', headers: auth() }).catch(() => undefined);
    this.changed();
  }

  download(): Promise<Uint8Array> {
    return downloadBackup();
  }

  /**
   * Restores a backup (from the server or a file) into this phone, then keeps
   * backing up with the same password. Chats are merged: a restored entry
   * replaces the same key; media files that aren't in the backup show as gone.
   */
  async restore(blob: Uint8Array, password: string) {
    const { content, salt, key } = openBackup(blob, password);
    for (const [k, v] of content.kv) {
      if (!PREFIXES.some((p) => k.startsWith(p))) continue;
      let value = v;
      if (k.startsWith('msg:') && v && typeof v === 'object' && 'file' in v) {
        // Chat media isn't in the backup: the bubble shows it as unavailable.
        const m = v as { local?: string; fileState?: string };
        value = { ...m, local: undefined, fileState: m.fileState === 'viewed' ? 'viewed' : 'failed' };
      }
      if (k.startsWith('mem:')) continue; // re-created below with their files
      await this.kv.set(k, value);
    }
    for (const { m, data } of content.memories ?? []) await this.memories.restore(m, fromBase64(data));
    await this.kv.set(KEY_SLOT, { salt: toBase64(salt), key: toBase64(key) } satisfies Saved);
    this.changed();
    return { at: content.at, chats: content.kv.filter(([k]) => k.startsWith('conv:')).length };
  }
}

/** Server copy info (no engine needed). */
export async function backupInfo(): Promise<{ size: number; updatedAt: string } | null> {
  const r = await fetch(`${API_URL}/api/backup/info`, { headers: auth() }).catch(() => null);
  if (!r?.ok) return null;
  return ((await r.json()) as { backup: { size: number; updatedAt: string } | null }).backup;
}
