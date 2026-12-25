import { randomId } from '@/crypto/random';
import { Picked } from '../media/types';
import { Attachments } from './attachments';
import { MessageStore } from './store';
import {
  Capture,
  CAPTURE_TEXT,
  ChatMessage,
  DELETE_FOR_EVERYONE_MS,
  MAX_TEXT,
  Payload,
  STORY_CAPTURE_TEXT,
} from './types';

export interface ActionDeps {
  store: MessageStore;
  files: Attachments;
  queueOut(peer: string, payload: Payload, clientId?: string): Promise<unknown>;
  flush(): Promise<void>;
  emit(): void;
  unavailable(): boolean;
  /** «تعطيل المشاركة» is on in this chat (either side turned it on). */
  shareDisabled(peer: string): boolean;
}

/** What the user does in a chat: send, mark read, delete. Each change is encrypted and queued. */
export class MessageActions {
  constructor(private readonly deps: ActionDeps) {}

  async sendText(peer: string, text: string, storyReply = false) {
    const clean = text.trim().slice(0, MAX_TEXT);
    if (!clean || this.deps.unavailable()) return;
    const id = randomId();
    const at = Date.now();
    await this.deps.store.save({
      id,
      peer,
      mine: true,
      kind: 'text',
      text: clean,
      at,
      status: 'pending',
      storyReply: storyReply || undefined,
    });
    await this.deps.queueOut(
      peer,
      { v: 1, t: 'text', id, text: clean, at, ...(storyReply ? { storyReply: true as const } : {}) },
      id,
    );
    await this.deps.store.touch(peer);
    this.deps.emit();
    void this.deps.flush();
  }

  /** I took a screenshot / recorded this chat: both sides see a notice. */
  async sendCapture(peer: string, what: Capture, story = false) {
    if (this.deps.unavailable()) return;
    const id = randomId();
    const at = Date.now();
    const texts = story ? STORY_CAPTURE_TEXT : CAPTURE_TEXT;
    await this.deps.store.save({ id, peer, mine: true, kind: 'system', text: texts[what].mine, at });
    await this.deps.queueOut(
      peer,
      { v: 1, t: 'capture', id, at, what, ...(story ? { story: true as const } : {}) },
      id,
    );
    this.deps.emit();
    void this.deps.flush();
  }

  /** A photo, video, file, voice or video message. `once` = view once. */
  async sendFile(peer: string, picked: Picked, once = false) {
    if (this.deps.unavailable()) return;
    const id = randomId();
    const at = Date.now();
    const m = await this.deps.files.create(peer, id, at, picked, once);
    await this.deps.queueOut(peer, { v: 1, t: 'file', id, at, file: m.file! }, id);
    await this.deps.store.touch(peer);
    this.deps.emit();
    void this.deps.flush();
  }

  /** Marks their messages as read and tells them (encrypted). */
  async markRead(peer: string) {
    if (this.deps.unavailable()) return;
    const unread = (await this.deps.store.messages(peer)).filter(
      (m) => !m.mine && m.kind !== 'system' && !m.read && !m.file?.once,
    );
    if (unread.length === 0) return;
    for (const m of unread) await this.deps.store.update(peer, m.id, (x) => ({ ...x, read: true }));
    await this.deps.queueOut(peer, {
      v: 1,
      t: 'read',
      ids: unread.map((m) => m.id),
      at: Date.now(),
    });
    await this.deps.store.touch(peer);
    this.deps.emit();
    void this.deps.flush();
  }

  async deleteForMe(peer: string, id: string) {
    await this.deps.files.forget((await this.deps.store.find(peer, id))?.m);
    await this.deps.store.remove(peer, id);
    await this.deps.store.touch(peer);
    this.deps.emit();
  }

  canDeleteForEveryone(m: ChatMessage) {
    return m.mine && m.kind !== 'system' && !m.deleted && Date.now() - m.at <= DELETE_FOR_EVERYONE_MS;
  }

  async deleteForEveryone(peer: string, id: string) {
    const found = await this.deps.store.find(peer, id);
    if (!found || !this.canDeleteForEveryone(found.m)) return;
    await this.deps.files.forget(found.m);
    await this.deps.store.update(peer, id, (m) => ({ ...m, text: null, deleted: true, local: undefined }));
    await this.deps.queueOut(peer, { v: 1, t: 'delete', id, at: Date.now() });
    await this.deps.store.touch(peer);
    this.deps.emit();
    void this.deps.flush();
  }

  /** Can this message be forwarded? Not view-once, not in a chat with «تعطيل المشاركة». */
  canForward(m: ChatMessage) {
    if (m.kind === 'system' || m.deleted || (m.text === null && m.kind === 'text')) return false;
    if (m.file?.once || m.fileState === 'viewed') return false;
    return !this.deps.shareDisabled(m.peer);
  }

  /**
   * Forwards one message to one or more friends. Each copy is a new message,
   * encrypted again for that friend (files are uploaded again with a new key).
   * They see «مُحوَّلة», never who wrote it first. Returns how many were sent.
   */
  async forward(fromPeer: string, id: string, toPeers: string[]): Promise<number> {
    if (this.deps.unavailable()) return 0;
    const found = await this.deps.store.find(fromPeer, id);
    if (!found || !this.canForward(found.m)) return 0;
    const m = found.m;
    const targets = [...new Set(toPeers)];
    let picked: Picked | null = null;
    if (m.kind === 'file' && m.file) {
      const bytes = await this.deps.files.bytesOf(fromPeer, id);
      if (!bytes) return 0;
      const { name, mime, size, width, height, duration, kind } = m.file;
      picked = { bytes, info: { kind, name, mime, size, width, height, duration } };
    }
    for (const peer of targets) {
      const newId = randomId();
      const at = Date.now();
      if (picked) {
        const copy = await this.deps.files.create(peer, newId, at, picked, false, true);
        await this.deps.queueOut(peer, { v: 1, t: 'file', id: newId, at, file: copy.file!, fwd: true }, newId);
      } else if (m.text) {
        await this.deps.store.save({
          id: newId,
          peer,
          mine: true,
          kind: 'text',
          text: m.text,
          at,
          status: 'pending',
          forwarded: true,
        });
        await this.deps.queueOut(peer, { v: 1, t: 'text', id: newId, text: m.text, at, fwd: true }, newId);
      }
      await this.deps.store.touch(peer);
    }
    this.deps.emit();
    void this.deps.flush();
    return targets.length;
  }

  /** Removes a conversation (and its files) from this phone only. */
  async deleteConversation(peer: string) {
    for (const m of await this.deps.store.messages(peer)) await this.deps.files.forget(m);
    await this.deps.store.removeConversation(peer);
    this.deps.emit();
  }
}
