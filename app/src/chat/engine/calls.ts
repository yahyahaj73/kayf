import { AppState } from 'react-native';
import { ApiError } from '@/api/client';
import { callsApi } from '@/api/endpoints';
import { randomId } from '@/crypto/random';
import { rtc } from '@/calls/rtc';
import { CallCamera } from '@/calls/camera';
import type { RtcPeer, RtcStream } from '@/calls/rtc-types';
import { callSound } from '@/calls/sound';
import { callEmoji } from './call-emoji';
import { gathered, relayedBytes } from './call-link';
import { CallEnd, CallState, newCall } from './call-state';
import { CallOp, CallOutcome, Payload } from './types';

export type { CallEnd, CallPhase, CallState } from './call-state';

/** How long a call rings before it counts as missed. */
const RING_MS = 45_000;
/** An offer older than this (delivered late) is only shown as a missed call. */
const STALE_OFFER_MS = 50_000;
/** A dropped connection gets this long to come back. */
const RECONNECT_MS = 10_000;

export type CallLog = (
  peer: string,
  id: string,
  out: boolean,
  video: boolean,
  outcome: CallOutcome,
  at: number,
  dur: number,
) => Promise<void>;

interface Deps {
  /** Writes the call line in the chat. */
  log: CallLog;
  send: (peer: string, p: Payload) => Promise<void>;
  emit: () => void;
  friendName: (peer: string) => string;
  /** In a group call: other calls hear «busy». */
  inGroup: () => boolean;
  /** Keep the live channel open while a call is on (even in the background). */
  keepAlive: (on: boolean) => void;
}

/**
 * One 1:1 call at a time over WebRTC, voice or video, encrypted between the two
 * phones. The 4 emoji come from both DTLS fingerprints: the same on both phones
 * = nobody swapped them on the way. Every call has a video line from the start,
 * so either side can turn the camera on or off at any time.
 */
export class CallManager {
  state: CallState | null = null;
  private logged = new Set<string>();
  private pc: RtcPeer | null = null;
  private mic: RtcStream | null = null;
  private readonly camera = new CallCamera();
  /** The friend's picture (shown while `theirCam`). */
  remoteVideo: RtcStream | null = null;
  /** What the friend was last told about my camera. */
  private toldCam: 'off' | 'camera' | 'screen' = 'off';
  /** What the friend was last told about my microphone. */
  private toldMuted = false;
  /** The camera was on when the app went to the background. */
  private paused = false;
  /** Sharing the screen (or being asked): the picture goes on in the background. */
  private sharing = false;
  private camBefore = false;
  private stopRemote: (() => void) | null = null;
  private offerSdp: string | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private dropTimer: ReturnType<typeof setTimeout> | null = null;
  /** Calls already finished here (late signals for them are ignored). */
  private finished = new Set<string>();

  constructor(private readonly deps: Deps) {
    // Android takes the camera away in the background: close it, and open it
    // again when the app is back (the friend sees my photo meanwhile).
    AppState.addEventListener('change', (st) => {
      if (st === 'background' && this.state?.cam && !this.sharing) {
        this.paused = true;
        void this.setCamera(false);
      } else if (st === 'active' && this.paused) {
        this.paused = false;
        if (this.busy) void this.setCamera(true);
      }
    });
  }

  /** My own picture (null = camera off). */
  get localVideo() {
    return this.camera.local;
  }

  get frontCamera() {
    return this.camera.front;
  }

  get busy() {
    return !!this.state && this.state.phase !== 'ended';
  }

  // ------------------------------------------------------------ my actions

  async start(peer: string, video = false): Promise<void> {
    if (this.busy) return;
    const id = randomId(16);
    this.set(newCall(id, peer, true, video));
    this.deps.keepAlive(true);
    try {
      if (video) await this.setCamera(true); // my picture shows while it rings
      if (this.state?.id !== id || this.state.phase !== 'outgoing') return;
      const pc = await this.prepare(id);
      if (!pc || this.state?.id !== id) return;
      await this.camera.attach(pc.addTransceiver('video', { direction: 'sendrecv' }).sender);
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (this.state?.id !== id || this.state.phase !== 'outgoing') return;
      this.toldCam = this.myPicture();
      await this.deps.send(
        peer,
        this.payload(id, 'offer', { sdp: pc.localDescription!.sdp, video: this.toldCam !== 'off' }),
      );
      callSound.startRingback();
      this.later(RING_MS, () => {
        if (this.state?.id === id && this.state.phase === 'outgoing') {
          void this.deps.send(peer, this.payload(id, 'hangup')).catch(() => undefined);
          void this.finish('no_answer');
        }
      });
    } catch (e) {
      if (this.state?.id !== id) return;
      if (e instanceof ApiError && e.code === 'CALLS_PRIVACY') {
        this.logged.add(id); // no call line: the call never went out
        void this.finish('privacy');
      } else void this.finish('failed');
    }
  }

  /** `withCamera` false: answer a video call with voice only. */
  async accept(withCamera = true): Promise<void> {
    const s = this.state;
    if (!s || s.phase !== 'incoming' || !this.offerSdp) return;
    callSound.stopRinging();
    this.patch({ phase: 'connecting' });
    try {
      if (s.video && withCamera) await this.setCamera(true);
      const pc = await this.prepare(s.id);
      if (!pc || this.state?.id !== s.id || !this.offerSdp) return;
      await pc.setRemoteDescription({ type: 'offer', sdp: this.offerSdp });
      const line = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video');
      if (line) {
        line.direction = 'sendrecv';
        await this.camera.attach(line.sender);
      }
      this.patch({ canVideo: !!line });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (this.state?.id !== s.id || this.state.phase === 'ended') return;
      this.toldCam = this.myPicture();
      await this.deps.send(
        s.peer,
        this.payload(s.id, 'answer', { sdp: pc.localDescription!.sdp, video: this.toldCam !== 'off' }),
      );
      this.updateEmoji();
    } catch {
      if (this.state?.id === s.id) void this.finish('failed');
    }
  }

  async reject() {
    const s = this.state;
    if (!s || s.phase !== 'incoming') return;
    // Offline or refused: the call still ends here.
    await this.deps.send(s.peer, this.payload(s.id, 'reject')).catch(() => undefined);
    await this.finish('rejected');
  }

  async hangup() {
    const s = this.state;
    if (!s || s.phase === 'ended') return;
    if (s.phase === 'incoming') return this.reject();
    void this.deps.send(s.peer, this.payload(s.id, 'hangup')).catch(() => undefined);
    await this.finish(s.phase === 'outgoing' ? 'cancelled' : 'hangup');
  }

  /** The call goes on as a group call: end this one without the «ended» screen. */
  async movedToGroup() {
    const s = this.state;
    if (!s || s.phase === 'ended') return;
    await this.finish('hangup', true);
  }

  setMuted(muted: boolean) {
    this.patch({ muted });
    this.applyMute();
    this.tellMute();
  }

  /** The friend sees 🔇 next to my name (also when I muted before we connected). */
  private tellMute() {
    const s = this.state;
    if (!s || s.phase !== 'active' || this.toldMuted === s.muted) return;
    this.toldMuted = s.muted;
    void this.deps.send(s.peer, this.payload(s.id, 'mute', { muted: s.muted })).catch(() => undefined);
  }

  /** Also when the microphone opens after «كتم» was pressed (while it was ringing). */
  private applyMute() {
    const muted = this.state?.muted ?? false;
    this.mic?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    callSound.muteMic(muted);
  }

  /** Turns my camera on / off, at any time in the call. */
  async setCamera(on: boolean) {
    const s = this.state;
    if (!s || s.phase === 'ended' || s.phase === 'incoming') return;
    this.sharing = false;
    if (!on) {
      this.camera.close();
      this.patch({ cam: false, screen: false });
    } else {
      this.patch({ camError: false });
      const ok = await this.camera.open();
      const now = this.state;
      if (!now || now.id !== s.id || now.phase === 'ended') return this.camera.close();
      if (!ok) return this.patch({ camError: true });
      this.patch({ cam: true, screen: false, video: true });
      this.useVideoSound();
    }
    this.tellCamera();
  }

  /** «مشاركة الشاشة»: takes the camera's place; stopping brings the camera back if it was on. */
  async setScreen(on: boolean) {
    const s = this.state;
    if (!s || s.phase !== 'active' || !s.canVideo || s.screen === on) return;
    if (!on) return this.setCamera(this.camBefore);
    this.camBefore = s.cam;
    this.sharing = true;
    const ok = await this.camera.openScreen(() => void this.setScreen(false));
    const now = this.state;
    if (!now || now.id !== s.id || now.phase === 'ended') return this.camera.close();
    if (!ok) {
      this.sharing = false;
      return;
    }
    this.patch({ cam: true, screen: true, video: true });
    this.tellCamera();
  }

  private myPicture() {
    const s = this.state;
    return !s?.cam ? 'off' : s.screen ? 'screen' : 'camera';
  }

  async flipCamera() {
    await this.camera.flip().catch(() => undefined);
    this.deps.emit();
  }

  /** The friend shows my picture or my photo. */
  private tellCamera() {
    const s = this.state;
    if (!s || s.phase !== 'active' || this.toldCam === this.myPicture()) return;
    this.toldCam = this.myPicture();
    void this.deps
      .send(s.peer, this.payload(s.id, 'cam', { video: s.cam, screen: s.screen || undefined }))
      .catch(() => undefined);
  }

  /** Video is watched at arm's length: speaker, unless a headset is connected. */
  private useVideoSound() {
    if (this.state?.phase === 'active') callSound.videoRoute();
  }

  /** The ended screen was closed. */
  dismiss() {
    if (this.state?.phase === 'ended') this.set(null);
  }

  // ------------------------------------------------------------ from the friend

  /** Signals from the friend (inside the encryption). Never blocks the inbox. */
  onSignal(peer: string, p: Extract<Payload, { t: 'call' }>) {
    void this.handle(peer, p).catch(() => undefined);
  }

  private async handle(peer: string, p: Extract<Payload, { t: 'call' }>) {
    if (typeof p.id !== 'string' || this.finished.has(p.id)) return;
    const s = this.state && this.state.id === p.id && this.state.peer === peer ? this.state : null;

    if (p.op === 'offer' && typeof p.sdp === 'string') {
      const video = p.video === true;
      // The same call again (live, and in the list of ringing calls when the app
      // wakes up): it already rings here or is being answered. Never «busy».
      if (this.state?.id === p.id) return;
      // Delivered late (the phone was off): only a missed call.
      if (Date.now() - p.at > STALE_OFFER_MS) return this.log(peer, p.id, false, video, 'missed', p.at);
      if (this.busy || this.deps.inGroup()) {
        await this.deps.send(peer, this.payload(p.id, 'busy'));
        return this.log(peer, p.id, false, video, 'missed', p.at);
      }
      this.offerSdp = p.sdp;
      this.set(newCall(p.id, peer, false, video));
      this.deps.keepAlive(true);
      callSound.startRinging();
      await this.deps.send(peer, this.payload(p.id, 'ringing'));
      this.later(RING_MS, () => {
        if (this.state?.id === p.id && this.state.phase === 'incoming') void this.finish('missed');
      });
      return;
    }
    if (!s) return;
    if (p.op === 'ringing' && s.out && s.phase === 'outgoing') this.patch({ ringing: true });
    else if (p.op === 'answer' && s.out && s.phase === 'outgoing' && typeof p.sdp === 'string' && this.pc) {
      callSound.stopRingback();
      this.patch({ phase: 'connecting', theirCam: p.video === true, canVideo: /^m=video [1-9]/m.test(p.sdp) });
      await this.pc.setRemoteDescription({ type: 'answer', sdp: p.sdp });
      this.updateEmoji();
    } else if (p.op === 'cam') {
      const theirCam = p.video === true;
      this.patch({ theirCam, theirScreen: theirCam && p.screen === true, video: s.video || theirCam });
      if (theirCam) this.useVideoSound();
    } else if (p.op === 'mute') this.patch({ theirMuted: p.muted === true });
    else if (p.op === 'reject' && s.out) await this.finish('rejected');
    else if (p.op === 'busy' && s.out) await this.finish('busy');
    else if (p.op === 'hangup') await this.finish(s.phase === 'incoming' ? 'missed' : 'hangup');
  }

  // ------------------------------------------------------------ internals

  private payload(
    id: string,
    op: CallOp,
    extra: Pick<Extract<Payload, { t: 'call' }>, 'sdp' | 'video' | 'screen' | 'muted'> = {},
  ): Payload {
    return { v: 1, t: 'call', id, op, at: Date.now(), ...extra };
  }

  /** ICE servers + microphone + peer connection. Ends the call (with the reason) when one fails. */
  private async prepare(id: string): Promise<RtcPeer | null> {
    let iceServers;
    try {
      ({ iceServers } = await callsApi.ice());
    } catch (e) {
      await this.finish(e instanceof ApiError && e.code === 'CALLS_PAUSED' ? 'paused' : 'failed');
      return null;
    }
    try {
      this.mic = await rtc.microphone();
    } catch {
      await this.finish('mic');
      return null;
    }
    if (this.state?.id !== id) {
      this.mic.getTracks().forEach((t) => t.stop());
      return null;
    }
    this.applyMute();
    const pc = rtc.peer(iceServers);
    this.pc = pc;
    this.mic.getTracks().forEach((t) => pc.addTrack(t, this.mic!));
    pc.addEventListener('track', (ev) => {
      if (!ev.track) return;
      const stream = ev.streams?.[0] ?? rtc.streamOf(ev.track);
      if (ev.track.kind === 'video') {
        this.remoteVideo = rtc.streamOf(ev.track);
        this.deps.emit();
      } else if (!this.stopRemote) this.stopRemote = rtc.playRemote(stream);
    });
    pc.addEventListener('connectionstatechange', () => this.onConnection(id, pc.connectionState));
    return pc;
  }

  private onConnection(id: string, st: string) {
    const s = this.state;
    if (!s || s.id !== id || s.phase === 'ended') return;
    if (st === 'connected') {
      if (this.dropTimer) clearTimeout(this.dropTimer);
      this.dropTimer = null;
      if (s.phase !== 'active') {
        callSound.stopRingback();
        callSound.startCall(this.deps.friendName(s.peer));
        this.patch({ phase: 'active', connectedAt: Date.now(), weak: false });
        this.updateEmoji();
        if (s.cam || s.theirCam) this.useVideoSound();
        this.tellCamera(); // changed while connecting
        this.tellMute();
      } else this.patch({ weak: false });
    } else if (st === 'disconnected') {
      this.patch({ weak: true });
      if (!this.dropTimer) this.dropTimer = setTimeout(() => void this.finish('failed'), RECONNECT_MS);
    } else if (st === 'failed') {
      void this.finish('failed');
    }
  }

  private updateEmoji() {
    const l = this.pc?.localDescription?.sdp;
    const r = this.pc?.remoteDescription?.sdp;
    if (l && r) this.patch({ emoji: callEmoji(l, r) });
  }

  private async finish(end: CallEnd, silent = false) {
    const s = this.state;
    if (!s || s.phase === 'ended') return;
    this.finished.add(s.id);
    this.timers.forEach(clearTimeout);
    this.timers = [];
    if (this.dropTimer) clearTimeout(this.dropTimer);
    this.dropTimer = null;
    callSound.stopRinging();
    callSound.stopRingback();
    if (!silent) callSound.stopCall(); // the group call goes on with the same sound
    const talked = s.connectedAt ? Math.round((Date.now() - s.connectedAt) / 1000) : 0;
    this.patch({
      phase: 'ended',
      end,
      cam: false,
      theirCam: false,
      screen: false,
      theirScreen: false,
      theirMuted: false,
    });
    const pc = this.pc;
    this.pc = null;
    if (pc) {
      const bytes = s.connectedAt ? await relayedBytes(pc) : 0;
      if (bytes > 0) void callsApi.usage(Math.min(bytes, 20e9)).catch(() => undefined);
      pc.close();
    }
    this.camera.release();
    this.remoteVideo = null;
    this.paused = false;
    this.sharing = false;
    this.toldCam = 'off';
    this.toldMuted = false;
    this.mic?.getTracks().forEach((t) => t.stop());
    this.mic = null;
    this.stopRemote?.();
    this.stopRemote = null;
    this.offerSdp = null;
    if (silent) this.set(null);
    else this.deps.keepAlive(false);
    const outcome: CallOutcome = s.connectedAt
      ? 'done'
      : end === 'busy'
        ? 'busy'
        : end === 'rejected'
          ? 'rejected'
          : end === 'missed' || end === 'no_answer'
            ? 'missed'
            : end === 'failed' || end === 'paused' || end === 'mic'
              ? 'failed'
              : 'cancelled';
    await this.log(s.peer, s.id, s.out, s.video, outcome, Date.now(), talked);
    // The screen shows «انتهت المكالمة» briefly, then closes.
    this.later(end === 'privacy' ? 3500 : 1800, () => this.state?.id === s.id && this.set(null));
  }

  /** The call line in the chat (once per call). */
  private async log(peer: string, id: string, out: boolean, video: boolean, outcome: CallOutcome, at: number, dur = 0) {
    if (this.logged.has(id)) return;
    this.finished.add(id);
    this.logged.add(id);
    await this.deps.log(peer, id, out, video, outcome, at, dur).catch(() => undefined);
    this.deps.emit();
  }

  /**
   * Another of my devices answered / rejected this call: stop ringing here,
   * without a call line (that device writes it).
   */
  answeredElsewhere(id: string) {
    const s = this.state;
    if (!s || s.id !== id || s.phase !== 'incoming') return;
    this.logged.add(id);
    void this.finish('cancelled');
  }

  private later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(fn, ms));
  }

  private set(s: CallState | null) {
    this.state = s;
    this.deps.emit();
  }

  private patch(p: Partial<CallState>) {
    if (!this.state) return;
    this.state = { ...this.state, ...p };
    this.deps.emit();
  }
}
