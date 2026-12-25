import { api } from '@/api/client';
import { cloudApi, CloudStory } from '@/api/endpoints';
import { KV } from '../kv';
import { downloadCloudTo, uploadCloudLocal } from '../media/cloud-transfer';
import { keepPicked } from '../media/keep';
import { mediaContent } from '../media/storage';
import { Picked } from '../media/types';
import type { StoryRef } from '../engine/stories';

const LOCAL = (sid: string) => `csl:${sid}`;

/**
 * Stories from the server (cloud chats): the same on every device. The media is
 * a cloud file the audience may download; it is kept on the phone once opened.
 */
export class CloudStoryStore {
  private refs: StoryRef[] = [];
  private local = new Map<string, string>();
  private lastLoad = 0;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly userId: string,
    private readonly kv: KV,
    private readonly changed: () => void,
  ) {}

  async load() {
    for (const { key, value } of await this.kv.list<string>('csl:')) this.local.set(key.slice(4), value);
    const cached = await this.kv.get<StoryRef[]>('cstories');
    if (cached) this.refs = cached;
  }

  private toRef(s: CloudStory): StoryRef {
    return {
      sid: s.id,
      owner: s.owner === this.userId ? 'me' : s.owner,
      at: s.at,
      expiresAt: s.expiresAt,
      kind: s.kind,
      mime: s.mime,
      width: s.width,
      height: s.height,
      duration: s.duration,
      text: s.text,
      bg: s.bg,
      gallery: s.gallery,
      link: s.link,
      seconds: s.seconds,
      sound: s.sound,
      fileId: s.fileId ?? undefined,
      local: this.local.get(s.id),
      seen: s.seen,
      pinned: s.pinned,
      views: s.views,
    };
  }

  refresh(force = false): Promise<void> {
    if (this.loading) return this.loading;
    if (!force && Date.now() - this.lastLoad < 15_000) return Promise.resolve();
    this.lastLoad = Date.now();
    this.loading = cloudApi
      .stories()
      .then(async ({ stories }) => {
        this.refs = stories.map((s) => this.toRef(s));
        await this.kv.set('cstories', this.refs);
        this.changed();
      })
      .catch(() => undefined)
      .finally(() => {
        this.loading = null;
      });
    return this.loading;
  }

  private live(r: StoryRef) {
    return r.pinned || r.expiresAt > Date.now();
  }

  groups(): { owner: string; stories: StoryRef[]; unseen: boolean }[] {
    const by = new Map<string, StoryRef[]>();
    for (const r of this.refs) {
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

  posts(owner: string): StoryRef[] {
    return this.refs.filter((r) => r.owner === owner && this.live(r)).sort((a, b) => b.at - a.at);
  }

  of(owner: string): StoryRef[] {
    return this.groups().find((g) => g.owner === owner)?.stories ?? [];
  }

  async post(
    content: { picked: Picked } | { text: string; bg: [string, string] },
    audience: string[],
    hours: 12 | 24 | 48,
  ) {
    let body: Record<string, unknown>;
    let local: string | null = null;
    if ('picked' in content) {
      const i = content.picked.info;
      local = await keepPicked(this.userId, `story-new-${Date.now()}`, content.picked);
      const fileId = await uploadCloudLocal(local, i.mime);
      body = {
        kind: i.kind === 'video' ? 'video' : 'image',
        fileId,
        mime: i.mime,
        width: i.width,
        height: i.height,
        duration: i.duration,
        gallery: i.fromGallery === true,
        link: i.link,
        seconds: i.seconds,
        sound: i.sound,
      };
    } else {
      body = { kind: 'text', text: content.text.slice(0, 700), bg: content.bg };
    }
    const res = await cloudApi.postStory({ ...body, hours, audience });
    if (local) {
      this.local.set(res.id, local);
      await this.kv.set(LOCAL(res.id), local);
    }
    await this.refresh(true);
  }

  /** The file on this phone (downloaded the first time). */
  async open(r: StoryRef): Promise<string | null> {
    if (r.kind === 'text' || !r.fileId) return null;
    const have = this.local.get(r.sid);
    if (have) return have;
    const local = await downloadCloudTo(this.userId, `story-${r.sid}`, r.fileId, r.mime);
    this.local.set(r.sid, local);
    await this.kv.set(LOCAL(r.sid), local);
    this.refs = this.refs.map((x) => (x.sid === r.sid ? { ...x, local } : x));
    this.changed();
    return local;
  }

  async picked(r: StoryRef): Promise<Picked | null> {
    if (r.kind === 'text') return null;
    const local = await this.open(r);
    if (!local) return null;
    const c = await mediaContent(local);
    const video = r.kind === 'video';
    return {
      bytes: c.bytes,
      file: c.file,
      info: {
        kind: video ? 'video' : 'image',
        name: video ? 'story.mp4' : 'story.jpg',
        mime: r.mime ?? (video ? 'video/mp4' : 'image/jpeg'),
        size: c.size,
        width: r.width,
        height: r.height,
        duration: r.duration,
      },
    };
  }

  async markSeen(r: StoryRef) {
    if (r.owner === 'me' || r.seen) return;
    this.refs = this.refs.map((x) => (x.sid === r.sid ? { ...x, seen: true } : x));
    this.changed();
    void api(`/api/stories/${r.sid}/view`, { method: 'POST' }).catch(() => undefined);
  }

  views(sid: string) {
    return api<{ views: { id: string; displayName: string; viewedAt: string }[] }>(`/api/stories/${sid}/views`);
  }

  async setPinned(sid: string, pinned: boolean) {
    await api(`/api/stories/${sid}/pin`, { method: 'PUT', body: { pinned } });
    this.refs = this.refs.map((x) => (x.sid === sid ? { ...x, pinned } : x));
    this.changed();
  }

  async remove(sid: string) {
    await api(`/api/stories/${sid}`, { method: 'DELETE' }).catch(() => undefined);
    this.refs = this.refs.filter((x) => x.sid !== sid);
    this.changed();
  }
}
