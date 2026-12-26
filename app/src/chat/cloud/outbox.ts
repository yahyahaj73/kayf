import { ApiError } from '@/api/client';
import { cloudApi, CloudFileRef, CloudMessage } from '@/api/endpoints';
import { randomId } from '@/crypto/random';
import type { KV } from '../kv';
import { uploadCloudLocal } from '../media/cloud-transfer';
import { keepPicked, pickedSize } from '../media/keep';
import type { Picked } from '../media/types';
import { clean, TextEmoji } from '@/emoji/entities';
import { ChatMessage, MAX_TEXT } from '../engine/types';
import type { KindInput, Kinds, ReplyPreview } from '../kinds';
import type { CloudFiles } from './files';

/** A message written here that is not on the server yet (sent when online). */
/** The message being answered. */
export type Answer = ReplyPreview | null | undefined;
const answers = (r: Answer) => (r ? { replyTo: r.id, reply: r } : {});

export interface OutItem {
  peer: string;
  clientId: string;
  at: number;
  text?: string;
  /** «الإيموجي المميز» in the words. */
  emojis?: TextEmoji[];
  storyReply?: boolean;
  forwardOf?: string;
  /** «رد»: the server's id of the answered message, and what to show of it meanwhile. */
  replyTo?: string;
  reply?: ReplyPreview;
  /** A contact, list, place or sticker: what is sent, and how it looks until then. */
  input?: KindInput;
  shown?: { kind: ChatMessage['kind']; text: string; body: Kinds };
  /** An attachment: kept on the phone until uploaded. */
  file?: Omit<CloudFileRef, 'id'> & { id?: string; local: string };
  failed?: boolean;
}

interface Deps {
  userId: string;
  kv: KV;
  files: CloudFiles;
  emit: () => void;
  onSent: (peer: string, m: CloudMessage) => void;
}

/** Messages written on this phone, sent in order as soon as it is online. */
export class Outbox {
  items: OutItem[] = [];
  /** Upload progress of attachments (0..1). */
  readonly progress = new Map<string, number>();
  private flushing: Promise<void> | null = null;

  constructor(private readonly deps: Deps) {}

  async load() {
    this.items = (await this.deps.kv.get<OutItem[]>('cout')) ?? [];
  }

  save() {
    return this.deps.kv.set('cout', this.items).catch(() => undefined);
  }

  /** Forgets everything waiting for one chat. */
  async clear(peer: string) {
    this.items = this.items.filter((o) => o.peer !== peer);
    await this.save();
  }

  /** Removes one waiting message; false when it isn't here. */
  async remove(clientId: string) {
    const before = this.items.length;
    this.items = this.items.filter((o) => o.clientId !== clientId);
    if (this.items.length === before) return false;
    await this.save();
    return true;
  }

  add(o: OutItem) {
    this.items.push(o);
    void this.save();
    this.deps.emit();
    void this.flush();
  }

  async sendText(peer: string, text: string, storyReply = false, reply?: Answer, emojis: TextEmoji[] = []) {
    const d = clean({ text, emojis }, MAX_TEXT);
    if (!d.text) return;
    this.add({
      peer,
      clientId: randomId(),
      at: Date.now(),
      text: d.text,
      emojis: d.emojis.length ? d.emojis : undefined,
      storyReply: storyReply || undefined,
      ...answers(reply),
    });
  }

  sendKind(peer: string, input: KindInput, shown: NonNullable<OutItem['shown']>, reply?: Answer) {
    this.add({ peer, clientId: randomId(), at: Date.now(), input, shown, ...answers(reply) });
  }

  async sendFile(peer: string, picked: Picked, once = false, reply?: Answer) {
    const clientId = randomId();
    const local = await keepPicked(this.deps.userId, `out-${clientId}`, picked);
    const i = picked.info;
    this.add({
      peer,
      clientId,
      at: Date.now(),
      ...answers(reply),
      file: {
        kind: i.kind,
        name: i.name.slice(0, 200),
        mime: i.mime,
        size: pickedSize(picked),
        width: i.width,
        height: i.height,
        duration: i.duration,
        once: once || undefined,
        gallery: i.fromGallery || undefined,
        link: i.link,
        seconds: i.seconds,
        sound: i.sound,
        local,
      },
    });
  }

  /** Sends the outbox in order (one at a time). */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.flushNow().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async flushNow() {
    // Written while others are being sent: they go in the same round.
    for (;;) {
      const o = this.items.find((x) => !x.failed);
      if (!o) return;
      try {
        if (o.file && !o.file.id) {
          const id = await uploadCloudLocal(o.file.local, o.file.mime, (p) => {
            this.progress.set(o.clientId, p);
            this.deps.emit();
          });
          o.file.id = id;
          this.progress.delete(o.clientId);
          void this.save();
        }
        const { local: _l, ...ref } = o.file ?? ({} as NonNullable<OutItem['file']>);
        const { message } = await cloudApi.send(o.peer, {
          clientId: o.clientId,
          text: o.text,
          emojis: o.emojis,
          storyReply: o.storyReply,
          forwardOf: o.forwardOf,
          replyTo: o.replyTo,
          ...o.input,
          file: o.file ? (ref as CloudFileRef) : undefined,
        });
        if (o.file?.id) {
          await this.deps.files.keep(o.file.id, o.file.local);
        }
        this.items = this.items.filter((x) => x.clientId !== o.clientId);
        await this.save();
        this.deps.onSent(o.peer, message);
      } catch (e) {
        const permanent =
          e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status);
        if (!permanent) return; // offline: try again later, in order
        o.failed = true;
        await this.save();
        this.deps.emit();
      }
    }
  }
}
