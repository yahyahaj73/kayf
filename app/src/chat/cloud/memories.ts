import { cloudApi, CloudMemory } from '@/api/endpoints';
import { KV } from '../kv';
import { downloadCloudTo, uploadCloudLocal } from '../media/cloud-transfer';
import { keepPicked } from '../media/keep';
import { Picked } from '../media/types';
import type { Memory } from '../engine/memories';

/**
 * «ذكرياتي» on the server (cloud chats): every device of the account sees
 * them. Each one is downloaded to the phone once (`local` is '' until then).
 */
const QUEUE = 'cmemout';
const RETRY_MS = 15_000;

interface Waiting {
  id: string;
  at: number;
  kind: 'image' | 'video';
  mime: string;
  width?: number;
  height?: number;
  duration?: number;
  local: string;
  /** Uploaded already; only the entry is missing. */
  fileId?: string;
}

export class CloudMemoryStore {
  private items: (Memory & { fileId: string | null })[] = [];
  private local = new Map<string, string>();
  private fetching = new Set<string>();
  /** Saved here, still on their way to the server (survives closing the app). */
  private waiting: Waiting[] = [];
  private sending = false;
  private again: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly userId: string,
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    for (const { key, value } of await this.kv.list<string>('cml:')) this.local.set(key.slice(4), value);
    const cached = await this.kv.get<CloudMemory[]>('cmem');
    if (cached) this.set(cached);
    this.waiting = (await this.kv.get<Waiting[]>(QUEUE)) ?? [];
  }

  private set(list: CloudMemory[]) {
    this.items = list
      .filter((m) => m.kind !== 'text')
      .map((m) => ({
        id: m.id,
        at: m.at,
        kind: m.kind === 'video' ? 'video' : 'image',
        mime: m.mime ?? (m.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
        width: m.width,
        height: m.height,
        duration: m.duration,
        local: this.local.get(m.id) ?? '',
        fileId: m.fileId,
      }));
    for (const m of this.items) if (!m.local && m.fileId) void this.fetch(m.id, m.fileId, m.mime);
  }

  private async fetch(id: string, fileId: string, mime: string) {
    if (this.fetching.has(id)) return;
    this.fetching.add(id);
    try {
      const local = await downloadCloudTo(this.userId, `mem-${id}`, fileId, mime);
      this.local.set(id, local);
      await this.kv.set(`cml:${id}`, local);
      this.items = this.items.map((m) => (m.id === id ? { ...m, local } : m));
      this.changed();
    } catch {
      /* offline: tried again on the next refresh */
    } finally {
      this.fetching.delete(id);
    }
  }

  async refresh() {
    try {
      const { memories } = await cloudApi.memories();
      await this.kv.set('cmem', memories);
      this.set(memories);
      this.changed();
    } catch {
      /* offline */
    }
    void this.send();
  }

  list(): Memory[] {
    const waiting = this.waiting.map((w) => ({ ...w, waiting: true }));
    return [...waiting, ...this.items].sort((a, b) => b.at - a.at);
  }

  get(id: string) {
    return this.list().find((m) => m.id === id) ?? null;
  }

  /** Kept on the phone at once; the upload goes on by itself. */
  async add(p: Picked, at = Date.now()): Promise<void> {
    const id = `new-${at}-${Math.round(Math.random() * 1e6)}`;
    const local = await keepPicked(this.userId, `mem-${id}`, p);
    const { mime, width, height, duration } = p.info;
    this.waiting.push({
      id,
      at,
      kind: p.info.kind === 'video' ? 'video' : 'image',
      mime,
      width,
      height,
      duration,
      local,
    });
    await this.keepQueue();
    this.changed();
    void this.send();
  }

  private keepQueue() {
    return this.kv.set(QUEUE, this.waiting);
  }

  /** One after another; what fails is tried again later, nothing is lost. */
  private async send() {
    if (this.sending) return;
    this.sending = true;
    if (this.again) clearTimeout(this.again);
    this.again = null;
    try {
      while (this.waiting.length) {
        const w = this.waiting[0]!;
        if (!w.fileId) {
          w.fileId = await uploadCloudLocal(w.local, w.mime);
          await this.keepQueue();
        }
        const { kind, mime, width, height, duration, at, local, fileId } = w;
        const { id } = await cloudApi.addMemory({ kind, fileId, mime, width, height, duration, at });
        this.local.set(id, local);
        await this.kv.set(`cml:${id}`, local);
        const gone = !this.waiting.includes(w); // deleted while it was sent
        this.waiting = this.waiting.filter((x) => x !== w);
        await this.keepQueue();
        if (gone) void cloudApi.deleteMemory(id).catch(() => undefined);
        else if (!this.items.some((m) => m.id === id))
          this.items = [{ id, at, kind, mime, width, height, duration, local, fileId }, ...this.items];
        this.changed();
      }
    } catch {
      this.again = setTimeout(() => void this.send(), RETRY_MS);
    } finally {
      this.sending = false;
    }
  }

  async remove(id: string) {
    const w = this.waiting.find((x) => x.id === id);
    if (w) {
      this.waiting = this.waiting.filter((x) => x !== w);
      await this.keepQueue();
      this.changed();
      return;
    }
    await cloudApi.deleteMemory(id).catch(() => undefined);
    this.items = this.items.filter((m) => m.id !== id);
    this.changed();
  }
}
