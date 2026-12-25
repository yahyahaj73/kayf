import { AppState } from 'react-native';
import { ApiError } from '@/api/client';
import { chatApi } from '@/api/endpoints';
import { randomId } from '@/crypto/random';
import { KV, openKV } from '../kv';
import { Picked } from '../media/types';
import { Attachments } from './attachments';
import { ChatSettingsStore } from './chat-settings';
import { WallpaperStore } from './wallpapers';
import { StoryStore } from './stories';
import { MemoryStore } from './memories';
import { PrivateStoryLists } from './private-stories';
import { BackupManager } from './backup';
import { CallManager } from './calls';
import { Device } from './device';
import { FriendDirectory, FriendInfo } from './friends';
import { Inbound } from './inbound';
import { MessageActions } from './actions';
import { Outbox } from './outbox';
import { LiveChannel, LiveEvent } from './realtime';
import { safetyCode } from './safety';
import { DecryptError, Sessions } from './sessions';
import { MessageStore } from './store';
import { Capture, ChatMessage, ChatSettings, Conversation, Payload } from './types';

export * from './types';
export { TIMER_OPTIONS, timerLabel } from './chat-settings';
export type { Wallpaper } from './wallpapers';
export type { StoryRef } from './stories';
export type { Memory } from './memories';
export type { PrivateStoryList } from './private-stories';
export type { CallState, CallEnd, CallPhase } from './calls';
export { STORY_HOURS } from './stories';

const POLL_MS = 20_000;
const EXPIRE_EVERY_MS = 30_000;
const TYPING_SHOW_MS = 5_000;
const TYPING_SEND_EVERY_MS = 3_000;

/**
 * The chat engine: ties the parts together.
 *   device.ts    this phone's keys          sessions.ts  Olm encrypt / decrypt
 *   store.ts     messages on the phone      realtime.ts  live channel
 * The server only relays ciphertext. Read receipts and "delete for everyone"
 * travel inside encrypted messages; only "delivered" comes from the server.
 * Everything that touches keys runs one step at a time (`exclusive`).
 */
export class ChatEngine {
  private kv!: KV;
  private device!: Device;
  private store!: MessageStore;
  private sessions!: Sessions;
  private live!: LiveChannel;
  private files!: Attachments;
  private outbox!: Outbox;
  private inbound!: Inbound;
  private actions!: MessageActions;
  private settings!: ChatSettingsStore;
  wallpapers!: WallpaperStore;
  stories!: StoryStore;
  memories!: MemoryStore;
  privateStories!: PrivateStoryLists;
  backup!: BackupManager;
  calls!: CallManager;
  /** A call is on: keep the live channel open in the background. */
  private inCall = false;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private stopped = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private friends!: FriendDirectory;
  private typingUntil = new Map<string, number>();
  /** Bumped when a friend's online status may have changed (the screen asks again). */
  readonly presenceVersion = new Map<string, number>();
  private lastTypingSent = new Map<string, number>();
  private appStateSub: { remove(): void } | null = null;
  /** Set when the encryption library can't run here (shown on the chat screens). */
  unavailable: string | null = null;
  /**
   * The account's chats are on its other phone (one chat phone per account for
   * now). Nothing is read or sent here until the user moves them back.
   */
  elsewhere = false;

  private constructor(private readonly userId: string) {}

  static async start(userId: string): Promise<ChatEngine> {
    const e = new ChatEngine(userId);
    try {
      e.kv = await openKV(userId);
      e.device = new Device(e.kv);
      e.store = new MessageStore(e.kv);
      e.friends = new FriendDirectory(e.kv, () => e.emit());
      await e.friends.loadCached();
      e.sessions = new Sessions(e.kv, e.device, e.store);
      e.files = new Attachments(userId, e.store, () => e.emit());
      e.outbox = new Outbox(e.kv, e.store, e.sessions, e.files);
      e.settings = new ChatSettingsStore(e.kv, e.store, e.files);
      await e.settings.load();
      e.wallpapers = new WallpaperStore(e.kv, () => e.emit());
      await e.wallpapers.load();
      e.stories = new StoryStore(
        userId,
        e.kv,
        (peer, p) => e.queueOut(peer, p),
        () => void e.flushOutbox(),
        () => e.emit(),
      );
      await e.stories.load();
      e.memories = new MemoryStore(userId, e.kv, () => e.emit());
      await e.memories.load();
      e.privateStories = new PrivateStoryLists(e.kv, () => e.emit());
      await e.privateStories.load();
      e.backup = new BackupManager(e.kv, e.memories, () => e.emit());
      e.calls = new CallManager({
        log: async (peer, id, out, video, outcome, at, dur) => {
          const lineId = `call-${id}`;
          if (await e.store.find(peer, lineId)) return;
          await e.store.save({
            id: lineId,
            peer,
            mine: out,
            kind: 'call',
            text: '',
            at,
            read: out || outcome !== 'missed',
            call: { video, outcome, ...(outcome === 'done' ? { dur } : {}) },
          });
          await e.store.touch(peer);
        },
        send: async (peer, p) => {
          await e.queueOut(peer, p);
          await e.flushOutbox();
        },
        emit: () => e.emit(),
        friendName: (peer) => e.friends.get(peer)?.name ?? '',
        inGroup: () => false,
        keepAlive: (on) => {
          e.inCall = on;
          if (on) e.live?.resume();
          else if (AppState.currentState === 'background') e.live?.pause();
        },
      });
      e.inbound = new Inbound(e.store, e.files, e.settings, e.stories, (peer, p) => e.calls.onSignal(peer, p));
      e.actions = new MessageActions({
        store: e.store,
        files: e.files,
        queueOut: (peer, payload, clientId) => e.queueOut(peer, payload, clientId),
        flush: () => e.flushOutbox(),
        emit: () => e.emit(),
        unavailable: () => !!e.unavailable,
        shareDisabled: (peer) => e.settings.get(peer).noShare,
      });
      await e.exclusive(() => e.device.load());
    } catch (err) {
      e.unavailable = err instanceof Error ? err.message : String(err);
      return e;
    }
    e.live = new LiveChannel((ev) => e.onLive(ev));
    void e.exclusive(() => e.device.publish()).catch((err) => e.noteElsewhere(err)); // retried by sync() if offline
    void e.friends.refresh(true);
    void e.stories.refresh(true);
    // Daily encrypted backup (only when the user turned it on).
    setTimeout(() => void e.backup?.daily(), 20_000);
    e.live.connect();
    void e.sync();
    e.timers.push(setInterval(() => !e.live.ready && void e.sync(), POLL_MS));
    const expire = () =>
      void e.settings
        .expire()
        .then((any) => any && e.emit())
        .catch(() => undefined);
    expire();
    e.timers.push(setInterval(expire, EXPIRE_EVERY_MS));
    e.appStateSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        e.live.resume();
        void e.friends.refresh();
        void e.stories.refresh();
        void e.sync();
      } else if (s === 'background' && !e.inCall) {
        e.live.pause();
      }
    });
    return e;
  }

  stop() {
    this.stopped = true;
    this.timers.forEach(clearInterval);
    this.appStateSub?.remove();
    this.live?.stop();
    this.listeners.clear();
  }

  // ---------------------------------------------------------------- events

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  /** Runs key/session work one step at a time (pickles must not race). */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private onLive(ev: LiveEvent) {
    if (ev.type === 'ready' || ev.type === 'message' || ev.type === 'receipt') void this.sync();
    else if (ev.type === 'presence') {
      this.presenceVersion.set(ev.user, (this.presenceVersion.get(ev.user) ?? 0) + 1);
      this.emit();
    } else if (ev.type === 'friends') {
      void this.friends.refresh(true);
    } else if (ev.type === 'typing') {
      this.typingUntil.set(ev.from, Date.now() + TYPING_SHOW_MS);
      this.emit();
      setTimeout(() => this.emit(), TYPING_SHOW_MS + 50);
    }
  }

  // ---------------------------------------------------------------- friends + reading

  /** Reload names now (after renaming a friend, accepting a request…). */
  refreshFriends() {
    return this.friends?.refresh(true) ?? Promise.resolve();
  }

  friend(peer: string): FriendInfo | null {
    return this.friends?.get(peer) ?? null;
  }

  /** «رمز الأمان» with a friend (null until we have talked once). */
  async safetyCode(peer: string): Promise<string | null> {
    if (this.unavailable) return null;
    const theirs = await this.sessions.identityOf(peer);
    return theirs ? safetyCode(this.device.acct.curve25519, theirs) : null;
  }

  /** After «حذف حسابي»: removes every chat, file and key from this phone. */
  async wipeLocal() {
    if (this.unavailable) return;
    for (const c of await this.store.conversations()) await this.actions.deleteConversation(c.peer);
    this.wallpapers.clearCache();
    for (const { key } of await this.kv.list('')) await this.kv.del(key);
  }

  /** Incoming friend requests waiting (badge on «الأصدقاء»). */
  pendingRequests() {
    return this.friends?.pendingRequests ?? 0;
  }

  async conversations(): Promise<Conversation[]> {
    if (this.unavailable) return [];
    return (await this.store.conversations())
      .map((c) => ({
        ...c,
        name: this.friends.get(c.peer)?.name ?? '…',
        username: this.friends.get(c.peer)?.username ?? '',
        deleted: this.friends.get(c.peer)?.deleted,
        color: this.friends.get(c.peer)?.color,
        avatarV: this.friends.get(c.peer)?.avatarV,
      }))
      .sort((a, b) => b.lastAt - a.lastAt);
  }

  messages(peer: string): Promise<ChatMessage[]> {
    return this.unavailable ? Promise.resolve([]) : this.store.messages(peer);
  }

  isTyping(peer: string) {
    return (this.typingUntil.get(peer) ?? 0) > Date.now();
  }

  // ---------------------------------------------------------------- sending + actions (actions.ts)

  sendText = (peer: string, text: string, storyReply = false) => this.actions.sendText(peer, text, storyReply);
  sendCapture = (peer: string, what: Capture, story = false) => this.actions.sendCapture(peer, what, story);
  sendFile = (peer: string, picked: Picked, once = false) => this.actions.sendFile(peer, picked, once);
  markRead = (peer: string) => this.actions.markRead(peer);
  deleteForMe = (peer: string, id: string) => this.actions.deleteForMe(peer, id);
  canDeleteForEveryone = (m: ChatMessage) => this.actions.canDeleteForEveryone(m);
  deleteForEveryone = (peer: string, id: string) => this.actions.deleteForEveryone(peer, id);
  deleteConversation = (peer: string) => this.actions.deleteConversation(peer);
  canForward = (m: ChatMessage) => this.actions.canForward(m);
  forward = (fromPeer: string, id: string, toPeers: string[]) => this.actions.forward(fromPeer, id, toPeers);

  // ---------------------------------------------------------------- chat settings

  chatSettings(peer: string): ChatSettings {
    return this.settings?.get(peer) ?? { timer: null, noShare: false, at: 0 };
  }

  /** «مؤقت المحادثة» (null = off) / «تعطيل المشاركة»: both phones, encrypted. */
  async changeChatSettings(peer: string, change: { timer?: number | null; noShare?: boolean }) {
    if (this.unavailable) return;
    const p = this.settings.payload(change);
    if (!(await this.settings.apply(peer, change, p.at, true))) return;
    await this.queueOut(peer, p);
    this.emit();
    void this.flushOutbox();
  }

  /** Downloads a received attachment now (tap on it). */
  download(peer: string, id: string) {
    return this.files.download(peer, id);
  }

  /** The friend finished a view-once message: remove it here and tell the sender. */
  async finishViewOnce(peer: string, id: string) {
    if (!(await this.files.finishViewOnce(peer, id))) return;
    await this.queueOut(peer, { v: 1, t: 'viewed', id, at: Date.now() });
    await this.store.touch(peer);
    this.emit();
    void this.flushOutbox();
  }

  private queueOut(peer: string, payload: Payload, clientId?: string) {
    return this.outbox.add(peer, payload, clientId);
  }

  /** Messages written without a connection go out in order once it's back. */
  flushOutbox(): Promise<void> {
    if (this.elsewhere) return Promise.resolve();
    return this.exclusive(async () => {
      await this.outbox.flush();
      this.emit();
    }).catch((err) => this.noteElsewhere(err));
  }

  // ---------------------------------------------------------------- receiving

  sync(): Promise<void> {
    if (this.unavailable || this.stopped || this.elsewhere) return Promise.resolve();
    return this.exclusive(async () => {
      if (!this.device.acct.deviceId) await this.device.publish();
      await this.pullInbox();
      await this.pullReceipts();
    })
      .then(() => this.flushOutbox())
      .catch((err) => this.noteElsewhere(err))
      .finally(() => this.emit());
  }

  private noteElsewhere(err: unknown) {
    if (err instanceof ApiError && (err.code === 'NOT_THIS_DEVICE' || err.code === 'DEVICE_IN_USE')) {
      this.elsewhere = true;
      this.emit();
    }
  }

  /**
   * «نقل المحادثات لهذا الجوال»: this phone becomes the account's chat phone.
   * The other phone stops receiving (it shows the same choice). Messages waiting
   * for the other phone are dropped by the server.
   */
  async moveChatsHere() {
    if (this.unavailable) return;
    await this.exclusive(() => this.device.register(true));
    this.elsewhere = false;
    this.emit();
    await this.sync();
  }

  private async pullInbox() {
    for (let round = 0; round < 10; round += 1) {
      const { messages } = await chatApi.inbox();
      if (messages.length === 0) break;
      const touched = new Set<string>();
      for (const m of messages) {
        let p: Payload | null = null;
        try {
          p = JSON.parse(await this.sessions.decrypt(m)) as Payload;
        } catch (e) {
          const code = e instanceof DecryptError ? e.code : 'OLM';
          await this.store.systemNotice(m.from, `وصلت رسالة لم يمكن فك تشفيرها (${code}).`);
          await this.repairSession(m.from);
        }
        if (p) {
          try {
            await this.inbound.apply(m.from, p);
          } catch (e) {
            // Decrypted fine but could not be shown: never blame the encryption.
            await this.store.systemNotice(
              m.from,
              `تعذّر عرض رسالة (${p.t}: ${e instanceof Error ? e.message.slice(0, 40) : 'ERR'}).`,
            );
          }
        }
        touched.add(m.from);
      }
      await chatApi.ack(messages.map((m) => m.id));
      for (const p of touched) await this.store.touch(p);
      this.emit();
      if (messages.length < 200) break;
    }
    await this.device.topUpIfLow();
  }

  /** Last session repair per friend (at most one every 10 minutes). */
  private repairedAt = new Map<string, number>();

  /**
   * A message from this friend could not be decrypted: forget our sessions with
   * them and send a small message on a brand-new session. Their phone adopts it
   * (newest session first), so the next messages in both directions work again.
   */
  private async repairSession(peer: string) {
    const last = this.repairedAt.get(peer) ?? 0;
    if (Date.now() - last < 10 * 60_000) return;
    this.repairedAt.set(peer, Date.now());
    await this.sessions.renew(peer);
    await this.queueOut(peer, { v: 1, t: 'repair', id: randomId(), at: Date.now() });
  }

  private async pullReceipts() {
    const { receipts } = await chatApi.receipts();
    if (receipts.length === 0) return;
    const touched = new Set<string>();
    for (const r of receipts) {
      await this.store.update(r.peer, r.clientId, (m) =>
        m.status === 'pending' || m.status === 'sent' ? { ...m, status: 'delivered' } : null,
      );
      touched.add(r.peer);
    }
    await chatApi.ackReceipts(Math.max(...receipts.map((r) => r.id)));
    for (const p of touched) await this.store.touch(p);
  }

  // ---------------------------------------------------------------- actions (actions.ts)

  /** "typing…": sent at most every 3 s while the person types. */
  typing(peer: string) {
    const last = this.lastTypingSent.get(peer) ?? 0;
    if (Date.now() - last < TYPING_SEND_EVERY_MS) return;
    this.lastTypingSent.set(peer, Date.now());
    if (!this.live?.send({ type: 'typing', to: peer })) chatApi.typing(peer).catch(() => undefined);
  }
}
