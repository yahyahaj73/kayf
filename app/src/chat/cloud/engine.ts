import { ApiError } from '@/api/client';
import { AppState } from 'react-native';
import { MuteChoice, socialApi } from '@/api/endpoints';
import { chatApi, cloudApi, CloudChat, CloudMessage, CloudSettings } from '@/api/endpoints';
import { randomId } from '@/crypto/random';
import { KV, openKV } from '../kv';
import { Picked } from '../media/types';
import { BackupManager } from '../engine/backup';
import { SoundStore } from '@/sounds/store';
import { GroupCallManager } from '@/calls/group';
import { CallManager } from '../engine/calls';
import { FriendDirectory, FriendInfo } from '../engine/friends';
import { MemoryStore } from '../engine/memories';
import { PrivateStoryLists } from '../engine/private-stories';
import { LiveChannel, LiveEvent } from '../engine/realtime';
import { previewOf } from '../engine/store';
import { Capture, CallOp, ChatMessage, ChatSettings, Conversation, Payload } from '../engine/types';
import { WallpaperStore } from '../engine/wallpapers';
import { CloudFiles } from './files';
import type { SavePlace } from '@/camera/save-place';
import { CloudMemoryStore } from './memories';
import { SharedWalls } from './walls';
import { SAVED_NAME, KindInput, Reaction, ReplyPreview } from '../kinds';
import type { Draft, TextEmoji } from '@/emoji/entities';
import { StickerStore } from '@/stickers/store';
import { stopLive } from './live-share';
import { Answer, Outbox, OutItem } from './outbox';
import { QuickReplies } from './quick';
import { outMessage, toMessage } from './rows';
import { ReadState } from './unread';
import { CloudStoryStore } from './stories';

const POLL_MS = 20_000;
const FLUSH_MS = 15_000;
const TYPING_SHOW_MS = 5_000;
const TYPING_SEND_EVERY_MS = 3_000;
const KEEP_MESSAGES = 300;
/** «تعديل»: within two days (the server checks too). */
const EDIT_MS = 48 * 3600_000;

/**
 * Cloud chats (like Telegram): messages live on the server, encrypted in
 * transit and at rest, so every device of the account has the same chats.
 * The phone keeps a copy (works offline) and an outbox sent when online.
 * The old end-to-end engine (../engine) stays in the code for a future
 * «محادثة سرية».
 */
export class ChatEngine {
  private kv!: KV;
  private live!: LiveChannel;
  private friends!: FriendDirectory;
  wallpapers!: WallpaperStore;
  /** Wallpapers friends put on my side of our chats. */
  walls!: SharedWalls;
  stories!: CloudStoryStore;
  /** «مفضلتي» sounds and my own stickers. */
  sounds!: SoundStore;
  /** «ملصقات»: packs, recent, favourites. */
  stickers!: StickerStore;
  /** «الردود السريعة». */
  quick!: QuickReplies;
  memories!: CloudMemoryStore;
  /** «الذكريات»: where ⬇ saves (this phone, this account). */
  savePlace: SavePlace = 'memories';
  privateStories!: PrivateStoryLists;
  /** Hidden for cloud chats (kept for a future secret chat). */
  backup!: BackupManager;
  calls!: CallManager;
  /** Group calls (up to 8, through Cloudflare). */
  group!: GroupCallManager;
  unavailable: string | null = null;
  /** Cloud chats work on every device: never «elsewhere». */
  elsewhere = false;
  readonly presenceVersion = new Map<string, number>();

  private chats: CloudChat[] = [];
  private msgs = new Map<string, CloudMessage[]>();
  private peerReadAt = new Map<string, number>();
  private settings = new Map<string, CloudSettings>();
  private files!: CloudFiles;
  private outbox!: Outbox;
  private readonly reading = new ReadState(() => this.emit());
  private loadingPeer = new Map<string, Promise<void>>();
  private opened = new Set<string>();
  private typingUntil = new Map<string, number>();
  private lastTypingSent = new Map<string, number>();
  private listeners = new Set<() => void>();
  private timers: ReturnType<typeof setInterval>[] = [];
  private appStateSub: { remove(): void } | null = null;
  private stopped = false;
  private inCall = false;
  /** This app's id for call signalling (my other devices stop ringing). */
  private dev = randomId(12);

  private constructor(readonly userId: string) {}

  static async start(userId: string): Promise<ChatEngine> {
    const e = new ChatEngine(userId);
    try {
      e.kv = await openKV(userId);
      e.files = new CloudFiles(userId, e.kv, () => e.emit());
      e.outbox = new Outbox({
        userId,
        kv: e.kv,
        files: e.files,
        emit: () => e.emit(),
        onSent: (peer, m) => e.upsert(peer, m),
      });
      e.friends = new FriendDirectory(e.kv, () => e.emit());
      await e.friends.loadCached();
      e.wallpapers = new WallpaperStore(e.kv, () => e.emit());
      await e.wallpapers.load();
      e.walls = new SharedWalls(userId, e.kv, e.wallpapers, () => e.emit());
      await e.walls.load();
      e.stories = new CloudStoryStore(userId, e.kv, () => e.emit());
      await e.stories.load();
      e.sounds = new SoundStore(e.kv, () => e.emit());
      await e.sounds.load();
      e.stickers = new StickerStore(e.kv, () => e.emit());
      await e.stickers.load();
      e.quick = new QuickReplies(e.kv, () => e.emit());
      await e.quick.load();
      e.memories = new CloudMemoryStore(userId, e.kv, () => e.emit());
      await e.memories.load();
      e.savePlace = (await e.kv.get<SavePlace>('saveplace')) ?? 'memories';
      e.privateStories = new PrivateStoryLists(e.kv, () => e.emit());
      await e.privateStories.load();
      e.backup = new BackupManager(e.kv, new MemoryStore(userId, e.kv, () => e.emit()), () => e.emit());
      e.calls = new CallManager({
        send: (peer, p) => e.signal(peer, p),
        log: async (peer, id, out, video, outcome, _at, dur) => {
          // The caller writes the line; both people (and all their devices) see it.
          if (!out) return;
          const { message } = await cloudApi.logCall({ peer, callId: id, video, outcome, dur });
          e.upsert(peer, message);
        },
        emit: () => e.emit(),
        friendName: (peer) => e.friends.get(peer)?.name ?? '',
        inGroup: () => e.group.busy,
        keepAlive: (on) => {
          e.inCall = on;
          if (on) e.live?.resume();
          else if (AppState.currentState === 'background') e.live?.pause();
        },
      });
      e.group = new GroupCallManager({
        me: userId,
        dev: e.dev,
        calls: e.calls,
        emit: () => e.emit(),
        nameOf: (id, fallback) => e.friends.get(id)?.name ?? fallback,
        keepAlive: (on) => {
          e.inCall = on;
          if (on) e.live?.resume();
          else if (AppState.currentState === 'background') e.live?.pause();
        },
      });
      await e.loadCache();
    } catch (err) {
      e.unavailable = err instanceof Error ? err.message : String(err);
      return e;
    }
    e.live = new LiveChannel((ev) => e.onLive(ev));
    e.live.connect();
    void e.friends.refresh(true);
    void e.stories.refresh(true);
    void e.memories.refresh();
    void e.walls.refresh();
    void e.stickers.refresh();
    void e.quick.refresh();
    void e.sync();
    e.timers.push(setInterval(() => !e.live.ready && void e.sync(), POLL_MS));
    e.timers.push(setInterval(() => e.outbox.items.length && void e.outbox.flush(), FLUSH_MS));
    // «مؤقت المحادثة»: expired messages disappear from the screen at once.
    e.timers.push(setInterval(() => e.emit(), 30_000));
    e.appStateSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        // Edits and answers made meanwhile: open chats are read again.
        e.opened.clear();
        e.live.resume();
        void e.friends.refresh();
        void e.stories.refresh();
        void e.walls.refresh();
        void e.stickers.refresh();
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

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  // ---------------------------------------------------------------- cache on the phone

  private async loadCache() {
    this.chats = (await this.kv.get<CloudChat[]>('cchats')) ?? [];
    await this.outbox.load();
    await this.files.load();
    for (const { key, value } of await this.kv.list<{ m: CloudMessage[]; read: number; s: CloudSettings }>('cm:')) {
      const peer = key.slice(3);
      this.msgs.set(peer, value.m);
      this.peerReadAt.set(peer, value.read);
      this.settings.set(peer, value.s);
    }
  }

  private saveMsgs(peer: string) {
    const m = (this.msgs.get(peer) ?? []).slice(0, KEEP_MESSAGES);
    return this.kv
      .set(`cm:${peer}`, {
        m,
        read: this.peerReadAt.get(peer) ?? 0,
        s: this.settings.get(peer) ?? { timer: null, noShare: false },
      })
      .catch(() => undefined);
  }

  /** A message from the server (new or changed): newest first. */
  private upsert(peer: string, m: CloudMessage) {
    const before = this.msgs.get(peer) ?? [];
    const isNew = !before.some((x) => x.id === m.id);
    const list = before
      .filter((x) => x.id !== m.id && x.clientId !== m.clientId)
      // Edited: answers show the new words.
      .map((x) => (x.reply?.id === m.id ? { ...x, reply: { ...x.reply, text: m.text?.slice(0, 120) } } : x));
    list.push(m);
    list.sort((a, b) => b.at - a.at);
    this.msgs.set(peer, list);
    void this.saveMsgs(peer);
    const chat = this.chats.find((c) => c.peer === peer);
    if (chat) {
      if (m.at >= chat.last.at) chat.last = m;
      if (isNew && m.sender !== this.userId && m.kind !== 'system') chat.unread += 1;
    } else {
      void this.refreshChats();
    }
    this.files.auto(m);
    this.emit();
  }

  // ---------------------------------------------------------------- live events + sync

  private onLive(ev: LiveEvent) {
    if (ev.type === 'ready') this.opened.clear();
    if (ev.type === 'ready' || ev.type === 'message') void this.sync();
    else if (ev.type === 'presence') {
      this.presenceVersion.set(ev.user, (this.presenceVersion.get(ev.user) ?? 0) + 1);
      this.emit();
    } else if (ev.type === 'friends') void this.friends.refresh(true);
    else if (ev.type === 'library') {
      // A pack came, changed or was withdrawn; or somebody was verified.
      this.opened.clear();
      void this.friends.refresh(true);
      void this.stickers.refresh();
    } else if (ev.type === 'typing') {
      this.typingUntil.set(ev.from, Date.now() + TYPING_SHOW_MS);
      this.emit();
      setTimeout(() => this.emit(), TYPING_SHOW_MS + 50);
    } else if (ev.type === 'chat') this.onChat(ev.peer, ev.ev, ev.data);
    else if (ev.type === 'group') this.group.onEvent(ev);
    else if (ev.type === 'call') {
      const d = ev.data;
      if (d.elsewhere) {
        if (d.op === 'answer' || d.op === 'reject' || d.op === 'busy') this.calls.answeredElsewhere(d.callId);
        return;
      }
      this.calls.onSignal(ev.from, {
        v: 1,
        t: 'call',
        id: d.callId,
        op: d.op as CallOp,
        at: d.at,
        sdp: d.sdp,
        video: d.video,
        screen: d.screen,
        muted: d.muted,
      });
    }
  }

  private onChat(peer: string, ev: string, data: unknown) {
    if (ev === 'story') return void this.stories.refresh(true);
    if (ev === 'memories') return void this.memories.refresh();
    if (ev === 'walls') return void this.walls.refresh();
    if (ev === 'msg' || ev === 'update') {
      const m = data as CloudMessage;
      if (ev === 'msg' && m.sender !== this.userId) this.typingUntil.delete(peer);
      return this.upsert(peer, m);
    }
    if (ev === 'del') {
      const id = (data as { id: string }).id;
      this.forget(peer, id);
      void this.saveMsgs(peer);
      void this.refreshChats();
      return this.emit();
    }
    if (ev === 'read') {
      this.peerReadAt.set(peer, Math.max(this.peerReadAt.get(peer) ?? 0, (data as { at: number }).at));
      const chat = this.chats.find((c) => c.peer === peer);
      if (chat) chat.peerReadAt = this.peerReadAt.get(peer)!;
      void this.saveMsgs(peer);
      return this.emit();
    }
    if (ev === 'settings') {
      this.settings.set(peer, data as CloudSettings);
      void this.saveMsgs(peer);
      return this.emit();
    }
    // 'state' / 'reload': ask again.
    void this.refreshChats();
    if (ev === 'reload') void this.loadPeer(peer);
  }

  /** Deleted: gone here, and from the answers to it. */
  private forget(peer: string, id: string) {
    this.msgs.set(
      peer,
      (this.msgs.get(peer) ?? [])
        .filter((m) => m.id !== id)
        .map((m) => (m.reply?.id === id ? { ...m, reply: undefined, replyTo: undefined } : m)),
    );
  }

  private async refreshChats() {
    try {
      const { chats } = await cloudApi.chats();
      this.reading.apply(chats, this.userId);
      this.chats = chats;
      for (const c of chats) {
        this.peerReadAt.set(c.peer, Math.max(this.peerReadAt.get(c.peer) ?? 0, c.peerReadAt));
        // A chat that changed while we were away: reload its messages.
        const have = this.msgs.get(c.peer)?.[0];
        if (have && have.id !== c.last.id) void this.loadPeer(c.peer);
      }
      await this.kv.set('cchats', chats);
      this.emit();
    } catch {
      /* offline: keep the cached list */
    }
  }

  /** The newest messages of a chat from the server. */
  private loadPeer(peer: string): Promise<void> {
    const busy = this.loadingPeer.get(peer);
    if (busy) return busy;
    const run = cloudApi
      .messages(peer, { limit: 200 })
      .then(async ({ messages, peerReadAt, settings }) => {
        this.msgs.set(peer, messages);
        this.peerReadAt.set(peer, peerReadAt);
        this.settings.set(peer, settings);
        await this.saveMsgs(peer);
        for (const m of messages.slice(0, 40)) this.files.auto(m);
        this.emit();
      })
      .catch(() => undefined)
      .finally(() => this.loadingPeer.delete(peer));
    this.loadingPeer.set(peer, run);
    return run;
  }

  sync(): Promise<void> {
    if (this.stopped || this.unavailable) return Promise.resolve();
    return this.reading
      .retry()
      .then(() => Promise.all([this.refreshChats(), this.pendingCalls(), this.group.sync()]))
      .then(() => this.outbox.flush())
      .finally(() => this.emit());
  }

  /** Calls ringing for me now (the app was opened from «📞 مكالمة من …»). */
  private async pendingCalls() {
    try {
      const { calls } = await cloudApi.pendingCalls();
      for (const c of calls)
        this.calls.onSignal(c.from, {
          v: 1,
          t: 'call',
          id: c.callId,
          op: 'offer',
          at: c.at,
          sdp: c.sdp,
          video: c.video,
        });
    } catch {
      /* offline */
    }
  }

  private async signal(peer: string, p: Payload) {
    if (p.t !== 'call') return;
    const send = () =>
      cloudApi.signal({
        to: peer,
        callId: p.id,
        op: p.op,
        sdp: p.sdp,
        video: p.video,
        screen: p.screen,
        muted: p.muted,
        dev: this.dev,
      });
    // «رد» right after the phone woke up: the network may need a moment. What the
    // friend waits for is sent again instead of being lost.
    const again = p.op === 'answer' || p.op === 'reject' || p.op === 'hangup' ? 6 : 0;
    for (let left = again; ; left--) {
      try {
        await send();
        return;
      } catch (e) {
        const offline = !(e instanceof ApiError) || e.status === 0 || e.status >= 500;
        if (!offline || left <= 0) throw e;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }

  // ---------------------------------------------------------------- reading

  refreshFriends() {
    return this.friends?.refresh(true) ?? Promise.resolve();
  }

  friend(peer: string): FriendInfo | null {
    if (peer === this.userId) return { name: SAVED_NAME, username: '' };
    return this.friends?.get(peer) ?? null;
  }

  /** «الرسائل المحفوظة»: my own chat. */
  isSaved(peer: string) {
    return peer === this.userId;
  }

  isLocked(peer: string) {
    return !!this.chats.find((c) => c.peer === peer)?.locked;
  }

  /** «رمز الأمان» is for end-to-end chats only (a future secret chat). */
  async safetyCode(_peer: string): Promise<string | null> {
    return null;
  }

  async moveChatsHere() {
    /* every device has the chats */
  }

  async wipeLocal() {
    await this.files.wipe();
    this.wallpapers?.clearCache();
    for (const { key } of await this.kv.list('')) await this.kv.del(key);
  }

  pendingRequests() {
    return this.friends?.pendingRequests ?? 0;
  }

  private message(peer: string, m: CloudMessage) {
    return toMessage(m, {
      me: this.userId,
      peer,
      peerReadAt: this.peerReadAt.get(peer) ?? 0,
      files: this.files,
      gone: (x) => this.stickers.isGone(x),
    });
  }

  async conversations(): Promise<Conversation[]> {
    if (this.unavailable) return [];
    const rows: Conversation[] = this.chats.map((c) => {
      const f = this.friend(c.peer);
      const last = this.message(c.peer, c.last);
      return {
        peer: c.peer,
        name: f?.name ?? '…',
        username: f?.username ?? '',
        deleted: f?.deleted,
        badge: f?.badge,
        color: f?.color,
        avatarV: f?.avatarV,
        // A locked chat's words stay behind its lock.
        lastText: c.locked ? 'محادثة مقفلة' : previewOf(last),
        lastAt: last.at,
        lastMine: last.mine,
        lastStatus: last.kind === 'system' || c.locked || this.isSaved(c.peer) ? undefined : last.status,
        unread: c.unread || (c.markedUnread ? 1 : 0),
        count: this.msgs.get(c.peer)?.length ?? 0,
        pinnedAt: c.pinnedAt,
        archived: c.archived,
        locked: c.locked,
        saved: this.isSaved(c.peer),
        muted: c.muted,
        markedUnread: c.markedUnread,
      };
    });
    // Waiting in the outbox: show it at the top (sent when online).
    for (const o of this.outbox.items) {
      const row = rows.find((r) => r.peer === o.peer);
      const m = outMessage(o);
      if (row && (row.lastAt > o.at || row.locked)) continue;
      const next = { lastText: previewOf(m), lastAt: o.at, lastMine: true, lastStatus: m.status };
      if (row) Object.assign(row, next);
      else {
        const f = this.friend(o.peer);
        rows.push({
          peer: o.peer,
          saved: this.isSaved(o.peer),
          name: f?.name ?? '…',
          username: f?.username ?? '',
          unread: 0,
          ...next,
        });
      }
    }
    // Every friend is here, also before the first message («الأصدقاء» has no tab).
    for (const [peer, f] of this.friends.current()) {
      if (rows.some((r) => r.peer === peer)) continue;
      rows.push({
        peer,
        name: f.name,
        username: f.username,
        badge: f.badge,
        color: f.color,
        avatarV: f.avatarV,
        lastText: 'اضغط للمحادثة',
        lastAt: 0,
        lastMine: false,
        unread: 0,
        newSince: f.since,
      });
    }
    // «الرسائل المحفوظة» is always there, last until something is in it.
    if (!rows.some((x) => x.saved))
      rows.push({
        peer: this.userId,
        name: SAVED_NAME,
        username: '',
        saved: true,
        lastText: 'احفظ هنا رسائلك وصورك وملفاتك',
        lastAt: 0,
        lastMine: false,
        unread: 0,
      });
    return rows.sort(
      (a, b) =>
        (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0) || (b.lastAt || (b.newSince ?? 0)) - (a.lastAt || (a.newSince ?? 0)),
    );
  }

  /** Oldest first (what the chat screen expects). */
  async messages(peer: string): Promise<ChatMessage[]> {
    if (this.unavailable) return [];
    // First look at this chat since the app started: fresh copy from the server.
    if (!this.opened.has(peer)) {
      this.opened.add(peer);
      void this.loadPeer(peer);
    }
    const now = Date.now();
    const server = (this.msgs.get(peer) ?? [])
      .filter((m) => !m.expiresAt || m.expiresAt > now)
      .map((m) => this.message(peer, m));
    const pending = this.outbox.items.filter((o) => o.peer === peer).map((o) => outMessage(o));
    return [...server, ...pending].sort((a, b) => a.at - b.at);
  }

  /** Called when a chat opens: the newest messages from the server. */
  openChat(peer: string) {
    return this.loadPeer(peer);
  }

  isTyping(peer: string) {
    return (this.typingUntil.get(peer) ?? 0) > Date.now();
  }

  // ---------------------------------------------------------------- sending

  /** Upload progress of attachments in the outbox (0..1). */
  get progress() {
    return this.outbox.progress;
  }

  sendText(peer: string, text: string, storyReply = false, reply?: Answer, emojis?: TextEmoji[]) {
    return this.outbox.sendText(peer, text, storyReply, reply, emojis);
  }

  sendFile(peer: string, picked: Picked, once = false, reply?: Answer) {
    return this.outbox.sendFile(peer, picked, once, reply);
  }

  /** A contact, checklist, place or sticker. */
  sendKind(peer: string, input: KindInput, shown: NonNullable<OutItem['shown']>, reply?: Answer) {
    this.outbox.sendKind(peer, input, shown, reply);
  }

  /** What an answer to this message carries (null: not on the server yet, or can't be answered). */
  replyTo(m: ChatMessage): ReplyPreview | null {
    if (!m.sid || m.kind === 'system' || m.deleted) return null;
    return {
      id: m.sid,
      clientId: m.id,
      sender: m.mine ? this.userId : m.peer,
      kind: m.kind,
      text: m.text?.slice(0, 120) || undefined,
      file: m.file?.kind,
    };
  }

  canEdit(m: ChatMessage) {
    if (!m.mine || !m.sid || m.kind !== 'text' || m.forwarded) return false;
    return this.isSaved(m.peer) || Date.now() - m.at < EDIT_MS;
  }

  /** «تعديل». Throws when the server refuses or can't be reached. */
  async edit(peer: string, id: string, d: Draft) {
    const m = this.find(peer, id);
    if (!m) return;
    const { message } = await cloudApi.editMessage(m.id, d.text, d.emojis);
    this.upsert(peer, message);
  }

  /** «التفاعل»: mine on this message (null = none). Shows at once, put back when it can't be saved. */
  async react(peer: string, id: string, mine: Reaction | null) {
    const m = this.find(peer, id);
    if (!m) return;
    const others = m.reactions?.filter((r) => r.user !== this.userId) ?? [];
    this.upsert(peer, { ...m, reactions: mine ? [...others, mine] : others });
    try {
      const { message } = await cloudApi.react(m.id, mine && (mine.ref ? { id: mine.ref.id } : { e: mine.e }));
      this.upsert(peer, message);
    } catch (e) {
      this.upsert(peer, m);
      throw e;
    }
  }

  /** «قائمة المهام»: shows at once, put back when it can't be saved. */
  async changeList(peer: string, id: string, change: { item: string; done: boolean } | { add: string }) {
    const m = this.find(peer, id);
    if (!m?.list) return;
    if ('item' in change)
      this.upsert(peer, {
        ...m,
        list: { ...m.list, items: m.list.items.map((i) => (i.id === change.item ? { ...i, done: change.done } : i)) },
      });
    try {
      await cloudApi.changeList(m.id, change);
    } catch (e) {
      if ('item' in change) this.upsert(peer, m);
      throw e;
    }
  }

  /** A message made outside the outbox («موقع مباشر»). */
  sent(peer: string, m: CloudMessage) {
    this.upsert(peer, m);
  }

  async stopLive(peer: string, id: string) {
    const m = this.find(peer, id);
    if (m) await stopLive(m.id);
  }

  async sendCapture(peer: string, what: Capture, story = false) {
    await cloudApi.capture(peer, what, story).catch(() => undefined);
  }

  /** The chat is open in front of the user (or «تحديد كمقروءة»). */
  async markRead(peer: string) {
    const chat = this.chats.find((c) => c.peer === peer);
    if (chat) await this.reading.markRead(chat, this.msgs.get(peer) ?? [], this.userId);
  }

  private find(peer: string, id: string) {
    return (this.msgs.get(peer) ?? []).find((m) => m.clientId === id || m.id === id) ?? null;
  }

  async deleteForMe(peer: string, id: string) {
    if (await this.outbox.remove(id)) return this.emit();
    const m = this.find(peer, id);
    if (!m) return;
    this.forget(peer, m.id);
    this.emit();
    if (m.place?.live && m.sender === this.userId) await stopLive(m.id).catch(() => undefined);
    await cloudApi.deleteMessage(m.id, false).catch(() => undefined);
  }

  /** Like Telegram: my own messages, any time, gone from both sides. */
  canDeleteForEveryone(m: ChatMessage) {
    return m.mine && !!m.sid && m.kind !== 'system' && m.kind !== 'call' && !this.isSaved(m.peer);
  }

  async deleteForEveryone(peer: string, id: string) {
    const m = this.find(peer, id);
    if (!m || m.sender !== this.userId) return;
    this.forget(peer, m.id);
    this.emit();
    if (m.place?.live) await stopLive(m.id).catch(() => undefined);
    await cloudApi.deleteMessage(m.id, true);
  }

  /** «حذف المحادثة»: from my side, or (both) my messages go from the friend's side too. */
  async deleteConversation(peer: string, both = false) {
    await cloudApi.deleteChat(peer, both);
    this.msgs.set(peer, []);
    this.chats = this.chats.filter((c) => c.peer !== peer);
    await this.outbox.clear(peer);
    await this.saveMsgs(peer);
    this.emit();
  }

  /** «مسح السجل»: empty on my side, the chat stays in the list. */
  async clearHistory(peer: string) {
    await cloudApi.clear(peer);
    this.msgs.set(peer, []);
    await this.outbox.clear(peer);
    await this.saveMsgs(peer);
    await this.refreshChats();
  }

  /** Pin (up to 5), archive (silent), mark unread. Throws when the server refuses. */
  async setChatState(peer: string, s: { pinned?: boolean; archived?: boolean; unread?: boolean; locked?: boolean }) {
    if (s.unread) this.reading.forget(peer);
    await cloudApi.state(peer, s);
    await this.refreshChats();
  }

  async muteChat(peer: string, choice: MuteChoice) {
    await socialApi.mute(peer, choice);
    await this.refreshChats();
  }

  canForward(m: ChatMessage) {
    if (!m.sid || m.file?.once || m.fileState === 'viewed') return false;
    if (m.kind === 'system' || m.kind === 'call' || m.place?.live) return false;
    return !this.chatSettings(m.peer).noShare;
  }

  /** One or more messages, in the order they were written. */
  async forward(fromPeer: string, ids: string[], toPeers: string[]) {
    const list = ids
      .map((id) => this.find(fromPeer, id))
      .filter((m) => !!m)
      .sort((a, b) => a.at - b.at);
    const now = Date.now();
    for (const peer of toPeers)
      list.forEach((m, i) => this.outbox.add({ peer, clientId: randomId(), at: now + i, forwardOf: m.id }));
    return list.length * toPeers.length;
  }

  async setSavePlace(place: SavePlace) {
    this.savePlace = place;
    this.emit();
    await this.kv.set('saveplace', place);
  }

  // ---------------------------------------------------------------- chat settings + files

  chatSettings(peer: string): ChatSettings {
    const s = this.settings.get(peer);
    const noShare = s?.noShare ?? false;
    return {
      timer: s?.timer ?? null,
      noShare,
      noShareMine: s?.noShareMine ?? noShare,
      noShareTheirs: s?.noShareTheirs ?? false,
      at: 0,
    };
  }

  async changeChatSettings(peer: string, change: { timer?: number | null; noShare?: boolean }) {
    const s = await cloudApi.settings(peer, change);
    this.settings.set(peer, s);
    void this.saveMsgs(peer);
    this.emit();
  }

  /** Downloads an attachment now (tap on it). */
  async download(peer: string, id: string) {
    const m = this.find(peer, id);
    if (m?.file && !m.viewed) return this.files.fetch(m.file.id, m.file.mime);
    return this.outbox.items.find((o) => o.clientId === id)?.file?.local ?? null;
  }

  /** The friend finished a view-once message: gone for both (the server deletes the file). */
  async finishViewOnce(peer: string, id: string) {
    const m = this.find(peer, id);
    if (!m?.file?.once || m.sender === this.userId) return;
    await this.files.drop(m.file.id);
    this.upsert(peer, { ...m, viewed: true });
    await cloudApi.viewed(m.id).catch(() => undefined);
  }

  /** "typing…": sent at most every 3 s while the person types. */
  typing(peer: string) {
    const last = this.lastTypingSent.get(peer) ?? 0;
    if (Date.now() - last < TYPING_SEND_EVERY_MS) return;
    this.lastTypingSent.set(peer, Date.now());
    if (!this.live?.send({ type: 'typing', to: peer })) chatApi.typing(peer).catch(() => undefined);
  }
}
