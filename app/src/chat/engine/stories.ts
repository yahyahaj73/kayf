import type { MediaExtras } from '@/api/endpoints';
import { api } from '@/api/client';
import { randomId } from '@/crypto/random';
import { decryptFile, encryptFile } from '../media/crypt';
import { deleteMedia, readMedia, saveMedia } from '../media/storage';
import { downloadStory, uploadStory } from '../media/transfer';
import { Picked } from '../media/types';
import { KV } from '../kv';
import { Payload } from './types';

/**
 * Stories, end-to-end encrypted. A photo / video is encrypted once with a fresh
 * AES-256-GCM key; the server keeps only the ciphertext and the chosen friends.
 * The key (and, for a text story, the text) goes to each of them inside the Olm
 * channel. Refs live in the encrypted store; expired ones are dropped.
 */
export type StoryKind = 'image' | 'video' | 'text';

export interface StoryRef extends MediaExtras {
  sid: string;
  /** The friend's id, or 'me'. */
  owner: string;
  at: number;
  expiresAt: number;
  kind: StoryKind;
  key?: string;
  iv?: string;
  mime?: string;
  width?: number;
  height?: number;
  duration?: number;
  text?: string;
  bg?: [string, string];
  gallery?: boolean;
  /** Cloud stories: the media file on the server. */
  fileId?: string;
  /** Decrypted file on this phone. */
  local?: string;
  seen?: boolean;
  pinned?: boolean;
  /** Mine: who it went to, and how many viewed it. */
  audience?: string[];
  views?: number;
}

export type StoryPayload = Extract<Payload, { t: 'story' }>;
const K = (owner: string, sid: string) => `story:${owner}:${sid}`;
export const STORY_HOURS = [12, 24, 48] as const;

export class StoryStore {
  private refs = new Map<string, StoryRef>();
  private lastAlive = 0;

  constructor(
    private readonly userId: string,
    private readonly kv: KV,
    private readonly send: (peer: string, p: Payload) => Promise<unknown>,
    private readonly flush: () => void,
    private readonly changed: () => void,
  ) {}

  async load() {
    for (const { key, value } of await this.kv.list<StoryRef>('story:')) this.refs.set(key, value);
    await this.sweep();
  }

  private live(r: StoryRef) {
    return r.pinned || r.expiresAt > Date.now();
  }

  private async sweep() {
    for (const [key, r] of this.refs) {
      if (this.live(r)) continue;
      this.refs.delete(key);
      await this.kv.del(key);
      await deleteMedia(r.local).catch(() => undefined);
    }
  }

  private async put(r: StoryRef) {
    const key = K(r.owner, r.sid);
    this.refs.set(key, r);
    await this.kv.set(key, r);
  }

  /** Current stories (not pinned-only) grouped by person; mine apart. */
  groups(): { owner: string; stories: StoryRef[]; unseen: boolean }[] {
    const by = new Map<string, StoryRef[]>();
    for (const r of this.refs.values()) {
      if (r.expiresAt <= Date.now()) continue;
      by.set(r.owner, [...(by.get(r.owner) ?? []), r]);
    }
    return [...by.entries()]
      .map(([owner, stories]) => ({
        owner,
        stories: stories.sort((a, b) => a.at - b.at),
        unseen: owner !== 'me' && stories.some((s) => !s.seen),
      }))
      .sort((a, b) => Number(b.unseen) - Number(a.unseen) || b.stories.at(-1)!.at - a.stories.at(-1)!.at);
  }

  /** A friend's (or my) current + pinned stories, newest first (profile «المنشورات»). */
  posts(owner: string): StoryRef[] {
    return [...this.refs.values()].filter((r) => r.owner === owner && this.live(r)).sort((a, b) => b.at - a.at);
  }

  of(owner: string): StoryRef[] {
    return this.groups().find((g) => g.owner === owner)?.stories ?? [];
  }

  /** From a friend (inside the encryption). */
  async receive(peer: string, p: StoryPayload) {
    if (!p.sid || typeof p.expiresAt !== 'number' || !['image', 'video', 'text'].includes(p.kind)) return;
    if (this.refs.has(K(peer, p.sid))) return;
    await this.put({
      sid: p.sid,
      owner: peer,
      at: p.at,
      expiresAt: Math.min(p.expiresAt, p.at + 49 * 3_600_000),
      kind: p.kind,
      key: p.key,
      iv: p.iv,
      mime: p.mime,
      width: p.width,
      height: p.height,
      duration: p.duration,
      text: typeof p.text === 'string' ? p.text.slice(0, 700) : undefined,
      bg: p.bg,
      gallery: p.gallery === true,
    });
    this.changed();
  }

  async removedByOwner(peer: string, sid: string) {
    const r = this.refs.get(K(peer, sid));
    if (!r) return;
    this.refs.delete(K(peer, sid));
    await this.kv.del(K(peer, sid));
    await deleteMedia(r.local).catch(() => undefined);
    this.changed();
  }

  async post(
    content: { picked: Picked } | { text: string; bg: [string, string] },
    audience: string[],
    hours: (typeof STORY_HOURS)[number],
  ) {
    const at = Date.now();
    let file: { key: string; iv: string; cipher: Uint8Array } | null = null;
    let meta: Partial<StoryRef> = {};
    if ('picked' in content) {
      const { cipher, key, iv } = await encryptFile(content.picked.bytes);
      file = { key, iv, cipher };
      const i = content.picked.info;
      meta = {
        kind: i.kind === 'video' ? 'video' : 'image',
        mime: i.mime,
        width: i.width,
        height: i.height,
        duration: i.duration,
        gallery: i.fromGallery === true,
        key,
        iv,
      };
    } else {
      meta = { kind: 'text', text: content.text.slice(0, 700), bg: content.bg };
    }
    const q = `hours=${hours}&audience=${audience.join(',')}`;
    const res = await uploadStory(q, file?.cipher ?? new Uint8Array(0));
    const ref: StoryRef = {
      sid: res.id,
      owner: 'me',
      at,
      expiresAt: at + hours * 3_600_000,
      ...(meta as Pick<StoryRef, 'kind'>),
      audience: res.audience,
      views: 0,
    };
    if ('picked' in content)
      ref.local = await saveMedia(this.userId, `story-${res.id}`, content.picked.bytes, ref.mime);
    await this.put(ref);
    const payload: StoryPayload = {
      v: 1,
      t: 'story',
      id: randomId(),
      sid: ref.sid,
      at,
      expiresAt: ref.expiresAt,
      kind: ref.kind,
      key: ref.key,
      iv: ref.iv,
      mime: ref.mime,
      width: ref.width,
      height: ref.height,
      duration: ref.duration,
      text: ref.text,
      bg: ref.bg,
      gallery: ref.gallery || undefined,
    };
    for (const id of res.audience) await this.send(id, payload);
    this.flush();
    this.changed();
  }

  /** The decrypted file (downloaded the first time). */
  async open(r: StoryRef): Promise<string | null> {
    if (r.kind === 'text') return null;
    if (r.local) return r.local;
    const cipher = await downloadStory(r.sid);
    const plain = await decryptFile(cipher, r.key!, r.iv!);
    const local = await saveMedia(this.userId, `story-${r.sid}`, plain, r.mime);
    await this.put({ ...r, local });
    return local;
  }

  /** The story as a file for «ذكرياتي» (my own stories only). */
  async picked(r: StoryRef): Promise<Picked | null> {
    if (r.kind === 'text') return null;
    const local = await this.open(r);
    if (!local) return null;
    const bytes = await readMedia(local);
    const video = r.kind === 'video';
    return {
      bytes,
      info: {
        kind: video ? 'video' : 'image',
        name: video ? 'story.mp4' : 'story.jpg',
        mime: r.mime ?? (video ? 'video/mp4' : 'image/jpeg'),
        size: bytes.length,
        width: r.width,
        height: r.height,
        duration: r.duration,
      },
    };
  }

  async markSeen(r: StoryRef) {
    if (r.owner === 'me' || r.seen) return;
    await this.put({ ...r, seen: true });
    this.changed();
    void api('/api/stories/' + r.sid + '/view', { method: 'POST' }).catch(() => undefined);
  }

  views(sid: string) {
    return api<{ views: { id: string; displayName: string; viewedAt: string }[] }>(`/api/stories/${sid}/views`);
  }

  async setPinned(sid: string, pinned: boolean) {
    await api(`/api/stories/${sid}/pin`, { method: 'PUT', body: { pinned } });
    const r = this.refs.get(K('me', sid));
    if (r) await this.put({ ...r, pinned });
    this.changed();
  }

  async remove(sid: string) {
    const r = this.refs.get(K('me', sid));
    await api(`/api/stories/${sid}`, { method: 'DELETE' }).catch(() => undefined);
    if (r) {
      for (const id of r.audience ?? []) {
        await this.send(id, { v: 1, t: 'story_del', id: randomId(), sid, at: Date.now() });
      }
      this.flush();
    }
    this.refs.delete(K('me', sid));
    await this.kv.del(K('me', sid));
    await deleteMedia(r?.local).catch(() => undefined);
    this.changed();
  }

  /** Drops stories the server no longer has for me; updates pin + view counts. */
  async refresh(force = false) {
    if (!force && Date.now() - this.lastAlive < 30_000) return;
    this.lastAlive = Date.now();
    await this.sweep();
    const ids = [...this.refs.values()].map((r) => r.sid);
    if (!ids.length) return;
    try {
      const { alive } = await api<{ alive: { id: string; pinned: boolean; views?: number }[] }>('/api/stories/alive', {
        method: 'POST',
        body: { ids: ids.slice(0, 500) },
      });
      const byId = new Map(alive.map((a) => [a.id, a]));
      for (const [key, r] of this.refs) {
        const a = byId.get(r.sid);
        if (!a) {
          this.refs.delete(key);
          await this.kv.del(key);
          await deleteMedia(r.local).catch(() => undefined);
        } else if (a.pinned !== !!r.pinned || (a.views !== undefined && a.views !== r.views)) {
          await this.put({ ...r, pinned: a.pinned, views: a.views ?? r.views });
        }
      }
      this.changed();
    } catch {
      /* offline */
    }
  }
}
