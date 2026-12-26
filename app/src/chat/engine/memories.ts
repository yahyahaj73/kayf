import { randomId } from '@/crypto/random';
import { deleteMedia, saveMedia } from '../media/storage';
import { Picked } from '../media/types';
import { KV } from '../kv';

/**
 * «ذكرياتي» (like Snapchat Memories): photos and videos taken in the app that
 * the user keeps. Stored on the phone (encrypted store + app files) and
 * included in the encrypted backup.
 */
export interface Memory {
  id: string;
  at: number;
  kind: 'image' | 'video';
  mime: string;
  width?: number;
  height?: number;
  duration?: number;
  local: string;
  /** On this phone, still on its way to the server. */
  waiting?: boolean;
}

export class MemoryStore {
  private items = new Map<string, Memory>();

  constructor(
    private readonly userId: string,
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    for (const { value } of await this.kv.list<Memory>('mem:')) this.items.set(value.id, value);
  }

  list(): Memory[] {
    return [...this.items.values()].sort((a, b) => b.at - a.at);
  }

  get(id: string) {
    return this.items.get(id) ?? null;
  }

  async add(p: Picked, at = Date.now()): Promise<Memory> {
    const id = randomId(12);
    const local = await saveMedia(this.userId, `mem-${id}`, p.bytes, p.info.mime);
    const m: Memory = {
      id,
      at,
      kind: p.info.kind === 'video' ? 'video' : 'image',
      mime: p.info.mime,
      width: p.info.width,
      height: p.info.height,
      duration: p.info.duration,
      local,
    };
    this.items.set(id, m);
    await this.kv.set(`mem:${id}`, m);
    this.changed();
    return m;
  }

  async remove(id: string) {
    const m = this.items.get(id);
    this.items.delete(id);
    await this.kv.del(`mem:${id}`);
    await deleteMedia(m?.local).catch(() => undefined);
    this.changed();
  }

  /** Restore: re-create a memory from backup bytes. */
  async restore(m: Omit<Memory, 'local'>, bytes: Uint8Array) {
    const local = await saveMedia(this.userId, `mem-${m.id}`, bytes, m.mime);
    const full = { ...m, local };
    this.items.set(m.id, full);
    await this.kv.set(`mem:${m.id}`, full);
  }
}
