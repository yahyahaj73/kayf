import { Attachments } from './attachments';
import { ChatSettingsStore } from './chat-settings';
import { MessageStore } from './store';
import { StoryStore } from './stories';
import { CAPTURE_TEXT, DELETE_FOR_EVERYONE_MS, MAX_TEXT, Payload, STORY_CAPTURE_TEXT } from './types';

/** Applies one decrypted payload from a friend to the local store. */
export class Inbound {
  constructor(
    private readonly store: MessageStore,
    private readonly files: Attachments,
    private readonly settings: ChatSettingsStore,
    private readonly stories: StoryStore,
    private readonly onCall: (peer: string, p: Extract<Payload, { t: 'call' }>) => void,
  ) {}

  async apply(peer: string, p: Payload) {
    if (p.v !== 1) return;
    if (p.t === 'text' && typeof p.text === 'string') {
      if (await this.store.find(peer, p.id)) return; // already have it
      await this.store.save({
        id: p.id,
        peer,
        mine: false,
        kind: 'text',
        text: p.text.slice(0, MAX_TEXT),
        at: p.at,
        read: false,
        forwarded: p.fwd === true || undefined,
        storyReply: p.storyReply === true || undefined,
      });
    } else if (p.t === 'read' && Array.isArray(p.ids)) {
      for (const id of p.ids.slice(0, 500)) {
        await this.store.update(peer, id, (m) => (m.mine ? { ...m, status: 'read' } : m));
      }
    } else if (p.t === 'delete') {
      // Only the sender's own message, and only within the hour.
      const found = await this.store.find(peer, p.id);
      if (found && !found.m.mine && p.at - found.m.at <= DELETE_FOR_EVERYONE_MS + 5 * 60_000) {
        await this.files.forget(found.m);
        await this.store.update(peer, p.id, (m) => ({ ...m, text: null, deleted: true, local: undefined }));
      }
    } else if (p.t === 'file' && p.file && typeof p.file === 'object') {
      await this.files.receive(peer, p.id, p.at, p.file, p.fwd === true);
    } else if (p.t === 'viewed') {
      await this.files.viewedByFriend(peer, p.id);
    } else if (p.t === 'settings') {
      await this.settings.apply(peer, { timer: p.timer, noShare: p.noShare }, p.at, false);
    } else if (p.t === 'call') {
      this.onCall(peer, p);
    } else if (p.t === 'story') {
      await this.stories.receive(peer, p);
    } else if (p.t === 'story_del' && typeof p.sid === 'string') {
      await this.stories.removedByOwner(peer, p.sid);
    } else if (p.t === 'capture' && (p.what === 'screenshot' || p.what === 'recording')) {
      // A chat notice only counts while «تعطيل المشاركة» is on here: older builds
      // (before update 4) report every screenshot, even in normal chats.
      if (!p.story && !this.settings.get(peer).noShare) return;
      if (await this.store.find(peer, p.id)) return;
      await this.store.save({
        id: p.id,
        peer,
        mine: false,
        kind: 'system',
        text: (p.story ? STORY_CAPTURE_TEXT : CAPTURE_TEXT)[p.what].theirs,
        // Received time, not the friend's clock: keeps it after «عطّل المشاركة».
        at: Math.max(Date.now(), p.at),
        read: true,
      });
    }
  }
}
