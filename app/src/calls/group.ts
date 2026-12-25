import { AppState } from 'react-native';
import { ApiError } from '@/api/client';
import { callsApi, groupApi, GroupRoom, IceServer } from '@/api/endpoints';
import type { CallManager } from '@/chat/engine/calls';
import type { LiveEvent } from '@/chat/engine/realtime';
import { CallCamera } from './camera';
import { rtc } from './rtc';
import type { RtcPeer, RtcSender, RtcStream, RtcTrack } from './rtc-types';
import { callSound } from './sound';

export const GROUP_MAX = 8;
const GATHER_MS = 2_500;
const HERE_EVERY_MS = 20_000;
const LISTEN_EVERY_MS = 600;
const LOUD = 0.02;

export type GroupEnd = 'left' | 'alone' | 'failed' | 'off' | 'paused' | 'full' | 'privacy' | 'mic' | 'missed';

export interface GroupState {
  id: string;
  phase: 'incoming' | 'joining' | 'active' | 'ended';
  /** Incoming: who invited me. */
  from: string | null;
  room: GroupRoom;
  video: boolean;
  connectedAt: number | null;
  muted: boolean;
  cam: boolean;
  camError: boolean;
  /** I'm sharing my screen. */
  screen: boolean;
  /** Members talking right now. */
  talking: string[];
  end: GroupEnd | null;
}

interface Deps {
  me: string;
  dev: string;
  calls: CallManager;
  emit: () => void;
  nameOf: (id: string, fallback: string) => string;
  keepAlive: (on: boolean) => void;
}

/** One thing I send (my voice, or my camera): its own connection to Cloudflare. */
interface Sending {
  pc: RtcPeer;
  sender: RtcSender;
}

/**
 * Group calls: I send one copy of my voice / picture to Cloudflare and receive
 * everyone else's over one connection. The room (who is in, who is ringing)
 * comes from our server; every change arrives as a full picture of the room, so
 * a lost event repairs itself with the next one.
 */
export class GroupCallManager {
  state: GroupState | null = null;
  private readonly camera = new CallCamera();
  private mic: RtcStream | null = null;
  private ice: IceServer[] = [];
  private voice: Sending | null = null;
  private picture: Sending | null = null;
  private recv: RtcPeer | null = null;
  /** What each receiving line carries: mid → track name. */
  private lines = new Map<string, string>();
  private incoming = new Map<string, RtcTrack>();
  private streams = new Map<string, RtcStream>();
  private players = new Map<string, () => void>();
  private asked = new Set<string>();
  /** Receiving is negotiated one step at a time. */
  private queue: Promise<unknown> = Promise.resolve();
  private timers: ReturnType<typeof setInterval>[] = [];
  private closing: ReturnType<typeof setTimeout> | null = null;
  private pausedCam = false;
  /** Sharing the screen (or being asked): the picture goes on in the background. */
  private sharing = false;
  private camBefore = false;

  constructor(private readonly deps: Deps) {
    AppState.addEventListener('change', (st) => {
      if (st === 'background' && this.state?.cam && !this.sharing) {
        this.pausedCam = true;
        void this.setCamera(false);
      } else if (st === 'active' && this.pausedCam) {
        this.pausedCam = false;
        if (this.busy) void this.setCamera(true);
      }
    });
  }

  get busy() {
    return !!this.state && this.state.phase !== 'ended';
  }

  get localVideo() {
    return this.camera.local;
  }

  get frontCamera() {
    return this.camera.front;
  }

  nameOf(m: { id: string; name: string }) {
    return this.deps.nameOf(m.id, m.name);
  }

  /** A member's live picture (null: camera off, or not here yet). */
  videoOf(id: string): RtcStream | null {
    const track = this.state?.room.members.find((m) => m.id === id)?.video;
    return track ? (this.streams.get(track) ?? null) : null;
  }

  // ------------------------------------------------------------ my actions

  /** ➕ in a 1:1 call: the friend moves along and the others ring. */
  async addToCall(users: string[]): Promise<void> {
    const one = this.deps.calls.state;
    if (!one || one.phase !== 'active' || this.busy || !users.length) return;
    const { muted, cam } = one;
    try {
      const { room } = await groupApi.create({
        dev: this.deps.dev,
        video: one.video,
        invite: users,
        peer: one.peer,
        move: one.id,
      });
      await this.enter(room, { muted, cam });
      await this.deps.calls.movedToGroup();
    } catch (e) {
      throw new Error(this.reason(e));
    }
  }

  async invite(users: string[]) {
    if (this.state?.phase !== 'active') return;
    let refused: string[];
    try {
      ({ refused } = await groupApi.invite(this.state.id, users));
    } catch (e) {
      throw new Error(this.reason(e));
    }
    if (refused.length === users.length) throw new Error('privacy' satisfies GroupEnd);
  }

  async accept(withCamera = true) {
    const s = this.state;
    if (s?.phase !== 'incoming') return;
    callSound.stopRinging();
    await this.join(s.id, { muted: false, cam: s.video && withCamera });
  }

  async decline() {
    const s = this.state;
    if (s?.phase !== 'incoming') return;
    void groupApi.decline(s.id).catch(() => undefined);
    this.finish('left', true);
  }

  async leave() {
    const s = this.state;
    if (!s || s.phase === 'ended') return;
    if (s.phase === 'incoming') return this.decline();
    void groupApi.leave(s.id).catch(() => undefined);
    this.finish('left');
  }

  setMuted(muted: boolean) {
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    callSound.muteMic(muted);
    this.patch({ muted });
    if (this.state) void groupApi.state(this.state.id, { muted }).catch(() => undefined);
  }

  async setCamera(on: boolean) {
    const s = this.state;
    if (!s || s.phase === 'ended' || s.phase === 'incoming') return;
    this.sharing = false;
    if (!on) {
      this.camera.close();
      this.camera.detach();
      this.closeSending('picture');
      this.patch({ cam: false, screen: false });
      void groupApi.state(s.id, { camera: false }).catch(() => undefined);
      return;
    }
    if (s.cam && !s.screen) return;
    this.patch({ camError: false });
    const ok = await this.camera.open();
    if (this.state?.id !== s.id || !this.busy) return this.camera.close();
    if (!ok) return this.patch({ camError: true });
    this.patch({ cam: true, screen: false, video: true });
    callSound.videoRoute();
    if (s.screen) void groupApi.state(s.id, { screen: false }).catch(() => undefined);
    await this.sendPicture(s.id);
  }

  /** «مشاركة الشاشة», in the camera's place. */
  async setScreen(on: boolean) {
    const s = this.state;
    if (!s || s.phase !== 'active' || s.screen === on) return;
    if (!on) return this.setCamera(this.camBefore);
    this.camBefore = s.cam;
    this.sharing = true;
    const ok = await this.camera.openScreen(() => void this.setScreen(false));
    if (this.state?.id !== s.id || !this.busy) return this.camera.close();
    if (!ok) {
      this.sharing = false;
      return;
    }
    this.patch({ cam: true, screen: true, video: true });
    await groupApi.state(s.id, { screen: true }).catch(() => undefined);
    await this.sendPicture(s.id);
  }

  /** The camera or the screen is open: send it (an open connection just changes its picture). */
  private async sendPicture(id: string) {
    if (this.picture) return;
    try {
      // Cloudflare forgets a silent track after 30 s, so each time is a new one.
      const sending = await this.send(id, 'video', this.camera.local!.getVideoTracks()[0]!, this.camera.local!);
      if (!this.state?.cam || this.state.id !== id) return sending.pc.close();
      this.picture = sending;
      await this.camera.attach(sending.sender);
    } catch {
      if (this.state?.id !== id) return;
      this.sharing = false;
      this.camera.close();
      this.patch({ cam: false, screen: false });
    }
  }

  async flipCamera() {
    await this.camera.flip().catch(() => undefined);
    this.deps.emit();
  }

  dismiss() {
    if (this.state?.phase === 'ended') this.set(null);
  }

  // ------------------------------------------------------------ from the server

  /** The app opened (or came back online): anything ringing, or a missed change. */
  async sync() {
    try {
      const s = this.state;
      if (s?.phase === 'active') {
        this.onRoom((await groupApi.state(s.id, {})).room);
        return;
      }
      if (this.busy) return;
      const { calls } = await groupApi.pending();
      const c = calls[0];
      if (c) this.onRing(c.from, c.room, c.move);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CALL_NOT_FOUND' && this.state?.phase === 'active') this.finish('alone');
    }
  }

  onEvent(ev: Extract<LiveEvent, { type: 'group' }>) {
    if (ev.ev === 'ring') return this.onRing(ev.from ?? '', ev.room as GroupRoom, ev.move);
    const s = this.state;
    if (!s || s.id !== ev.room.id || s.phase === 'ended') return;
    if (ev.ev === 'room') this.onRoom(ev.room as GroupRoom);
    else if (ev.ev === 'end') this.finish(s.phase === 'incoming' ? 'missed' : 'alone');
    else if (ev.ev === 'stop' && s.phase === 'incoming') this.finish('missed');
    // Answered on another of my devices.
    else if (ev.ev === 'answered' && ev.dev !== this.deps.dev) this.finish('left', true);
  }

  private onRing(from: string, room: GroupRoom, move?: string) {
    if (this.state?.id === room.id && this.busy) return;
    const one = this.deps.calls;
    if (move) {
      // My 1:1 call with this friend becomes the group call: go along by itself.
      if (one.state?.id !== move || one.state.phase !== 'active') return;
      const { muted, cam } = one.state;
      void this.join(room.id, { muted, cam, room }).then(() => one.movedToGroup());
      return;
    }
    if (this.busy || one.busy) return void groupApi.decline(room.id).catch(() => undefined);
    this.set(this.fresh(room, 'incoming', from));
    this.deps.keepAlive(true);
    callSound.startRinging();
  }

  private onRoom(room: GroupRoom) {
    const s = this.state;
    if (!s || s.id !== room.id || s.phase === 'ended') return;
    // Taken over by another of my devices.
    const me = room.members.find((m) => m.id === this.deps.me);
    if (s.phase === 'active' && me && me.dev !== this.deps.dev) return this.finish('left', true);
    this.patch({ room, video: s.video || room.video });
    if (s.phase === 'active') this.follow();
  }

  // ------------------------------------------------------------ joining

  private fresh(room: GroupRoom, phase: GroupState['phase'], from: string | null): GroupState {
    if (this.closing) clearTimeout(this.closing);
    this.closing = null;
    return {
      id: room.id,
      phase,
      from,
      room,
      video: room.video,
      connectedAt: null,
      muted: false,
      cam: false,
      camError: false,
      screen: false,
      talking: [],
      end: null,
    };
  }

  private async join(id: string, o: { muted: boolean; cam: boolean; room?: GroupRoom }) {
    if (!this.state || this.state.id !== id) {
      if (!o.room) return;
      this.set(this.fresh(o.room, 'joining', null));
    } else this.patch({ phase: 'joining' });
    try {
      const { room } = await groupApi.join(id, this.deps.dev);
      await this.enter(room, o);
    } catch (e) {
      if (this.state?.id === id) this.finish(this.reason(e));
    }
  }

  /** I'm a member of the room: microphone, send my voice, receive the others. */
  private async enter(room: GroupRoom, o: { muted: boolean; cam: boolean }) {
    if (this.state?.id !== room.id) this.set(this.fresh(room, 'joining', null));
    else this.patch({ phase: 'joining', room });
    this.deps.keepAlive(true);
    const id = room.id;
    this.ice = (await callsApi.ice()).iceServers;
    try {
      this.mic = await rtc.microphone();
    } catch {
      void groupApi.leave(id).catch(() => undefined);
      return this.finish('mic');
    }
    if (this.state?.id !== id || !this.busy) return void this.stopMic();
    this.mic.getAudioTracks().forEach((t) => (t.enabled = !o.muted));
    callSound.muteMic(o.muted);
    callSound.startCall('المجموعة');
    this.patch({ phase: 'active', connectedAt: Date.now(), muted: o.muted });
    callSound.videoRoute();
    this.timers.push(
      setInterval(() => void this.sync(), HERE_EVERY_MS),
      setInterval(() => void this.listen(), LISTEN_EVERY_MS),
    );
    if (o.muted) void groupApi.state(id, { muted: true }).catch(() => undefined);
    this.follow();
    try {
      this.voice = await this.send(id, 'audio', this.mic.getAudioTracks()[0]!, this.mic);
    } catch (e) {
      if (this.state?.id !== id || !this.busy) return;
      void groupApi.leave(id).catch(() => undefined);
      return this.finish(this.reason(e));
    }
    if (o.cam) await this.setCamera(true);
  }

  private reason(e: unknown): GroupEnd {
    const code = e instanceof ApiError ? e.code : '';
    if (code === 'GROUP_CALLS_OFF') return 'off';
    if (code === 'CALLS_PAUSED') return 'paused';
    if (code === 'GROUP_CALL_FULL') return 'full';
    if (code === 'CALLS_PRIVACY') return 'privacy';
    if (code === 'CALL_NOT_FOUND') return 'alone';
    return 'failed';
  }

  /** Opens a connection that sends one track, and tells the room once it is live. */
  private async send(id: string, kind: 'audio' | 'video', track: RtcTrack, stream: RtcStream): Promise<Sending> {
    const pc = rtc.peer(this.ice);
    try {
      const sender = pc.addTrack(track, stream) as RtcSender;
      await pc.setLocalDescription(await pc.createOffer());
      await this.gathered(pc);
      const mid = /^a=mid:(\S+)/m.exec(pc.localDescription!.sdp)?.[1] ?? '0';
      const { sdp } = await groupApi.publish(id, { kind, sdp: pc.localDescription!.sdp, mid });
      const up = this.connected(pc);
      await pc.setRemoteDescription({ type: 'answer', sdp });
      await up;
      await groupApi.live(id);
      return { pc, sender };
    } catch (e) {
      pc.close();
      throw e;
    }
  }

  private connected(pc: RtcPeer) {
    return new Promise<void>((ok, no) => {
      const t = setTimeout(() => no(new Error('TIMEOUT')), 15_000);
      const check = () => {
        if (pc.connectionState === 'connected') {
          clearTimeout(t);
          ok();
        } else if (pc.connectionState === 'failed') {
          clearTimeout(t);
          no(new Error('FAILED'));
        }
      };
      pc.addEventListener('connectionstatechange', check);
      check();
    });
  }

  private gathered(pc: RtcPeer) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise<void>((ok) => {
      const t = setTimeout(ok, GATHER_MS);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(t);
        ok();
      });
    });
  }

  // ------------------------------------------------------------ receiving

  private wanted() {
    return (this.state?.room.members ?? [])
      .filter((m) => m.id !== this.deps.me)
      .flatMap((m) => [m.audio, m.video])
      .filter((t): t is string => !!t);
  }

  /** Receive what the room has now; stop playing what is gone. */
  private follow() {
    const want = new Set(this.wanted());
    for (const [track, stop] of this.players)
      if (!want.has(track)) {
        stop();
        this.players.delete(track);
      }
    for (const track of this.streams.keys()) if (!want.has(track)) this.streams.delete(track);
    this.queue = this.queue.then(() => this.pull()).catch(() => undefined);
  }

  private async pull() {
    const s = this.state;
    if (s?.phase !== 'active') return;
    const missing = this.wanted().filter((t) => !this.asked.has(t));
    if (!missing.length) return;
    let fresh = false;
    if (!this.recv) {
      fresh = true;
      this.recv = this.receiver();
    }
    const pc = this.recv;
    missing.forEach((t) => this.asked.add(t));
    const retry = (list: string[]) => {
      list.forEach((t) => this.asked.delete(t));
      setTimeout(() => this.busy && this.follow(), 1500);
    };
    try {
      const r = await groupApi.pull(s.id, missing, fresh);
      const good = r.tracks.filter((t) => t.mid && !t.error);
      for (const t of good) this.lines.set(t.mid!, t.track);
      if (r.sdp) {
        await pc.setRemoteDescription({ type: 'offer', sdp: r.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        await this.gathered(pc);
        await groupApi.answer(s.id, pc.localDescription!.sdp);
      } else if (fresh) this.recv = null;
      good.forEach((t) => this.show(t.mid!));
      // Not sending yet (just joined, camera still opening): ask again.
      const got = new Set(good.map((t) => t.track));
      const rest = missing.filter((t) => !got.has(t));
      if (rest.length) retry(rest);
    } catch {
      if (this.recv !== pc) return;
      this.resetReceiver();
      retry([]);
    }
  }

  private receiver() {
    const pc = rtc.peer(this.ice);
    pc.addEventListener('track', (ev) => {
      const mid = ev.transceiver?.mid;
      if (!ev.track || mid === null || mid === undefined) return;
      this.incoming.set(mid, ev.track);
      this.show(mid);
    });
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState !== 'failed' || this.recv !== pc) return;
      this.resetReceiver();
      this.follow();
    });
    return pc;
  }

  /** A line has both its name (from the server) and its track (from WebRTC): play / show it. */
  private show(mid: string) {
    const name = this.lines.get(mid);
    const track = this.incoming.get(mid);
    if (!name || !track || this.streams.has(name) || !this.wanted().includes(name)) return;
    const stream = rtc.streamOf(track);
    this.streams.set(name, stream);
    if (track.kind === 'audio') this.players.set(name, rtc.playRemote(stream));
    this.deps.emit();
  }

  private resetReceiver() {
    this.recv?.close();
    this.recv = null;
    this.players.forEach((stop) => stop());
    this.players.clear();
    this.streams.clear();
    this.lines.clear();
    this.incoming.clear();
    this.asked.clear();
  }

  /** Who is talking: a purple frame around them. */
  private async listen() {
    const s = this.state;
    if (s?.phase !== 'active' || !this.recv) return;
    try {
      const stats = await this.recv.getStats();
      const loud = new Set<string>();
      stats.forEach((v) => {
        if (v.type !== 'inbound-rtp' || (v.kind ?? v.mediaType) !== 'audio') return;
        const track = this.lines.get(String(v.mid));
        if (track && Number(v.audioLevel ?? 0) > LOUD) loud.add(track);
      });
      const talking = s.room.members.filter((m) => m.audio && loud.has(m.audio) && !m.muted).map((m) => m.id);
      if (talking.join() !== this.state?.talking.join()) this.patch({ talking });
    } catch {
      /* not connected yet */
    }
  }

  // ------------------------------------------------------------ ending

  private async received(pc: RtcPeer): Promise<number> {
    let bytes = 0;
    try {
      const stats = await pc.getStats();
      stats.forEach((v) => {
        if (v.type === 'transport') bytes += Number(v.bytesReceived ?? 0);
      });
    } catch {
      /* closed */
    }
    return Math.round(bytes);
  }

  private closeSending(which: 'voice' | 'picture') {
    this[which]?.pc.close();
    this[which] = null;
  }

  private stopMic() {
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
  }

  private finish(end: GroupEnd, silent = false) {
    const s = this.state;
    if (!s || s.phase === 'ended') return;
    this.timers.forEach(clearInterval);
    this.timers = [];
    callSound.stopRinging();
    // `silent` before joining: a 1:1 call may still be using the sound.
    if (s.phase !== 'incoming') callSound.stopCall();
    this.patch({ phase: 'ended', end, cam: false, screen: false, talking: [] });
    this.pausedCam = false;
    this.sharing = false;
    this.camera.release();
    this.closeSending('voice');
    this.closeSending('picture');
    this.stopMic();
    // What I received counts towards the free 1,000 GB.
    const pc = this.recv;
    this.recv = null;
    this.resetReceiver();
    if (pc)
      void this.received(pc).then((bytes) => {
        pc.close();
        if (bytes > 0) void callsApi.usage(Math.min(bytes, 20e9)).catch(() => undefined);
      });
    this.deps.keepAlive(false);
    if (silent) this.set(null);
    else this.closing = setTimeout(() => this.state?.id === s.id && this.set(null), end === 'left' ? 900 : 2500);
  }

  private set(s: GroupState | null) {
    this.state = s;
    this.deps.emit();
  }

  private patch(p: Partial<GroupState>) {
    if (!this.state) return;
    this.state = { ...this.state, ...p };
    this.deps.emit();
  }
}
