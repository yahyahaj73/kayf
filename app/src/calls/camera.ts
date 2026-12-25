import { rtc } from './rtc';
import type { RtcSender, RtcStream } from './rtc-types';

/**
 * My camera during a call. Turning it off really closes it (its light goes
 * off). The video line exists from the start of every call, so the camera can
 * be turned on in the middle of a voice call without negotiating again.
 */
export class CallCamera {
  local: RtcStream | null = null;
  front = true;
  /** The picture being sent is my screen, not the camera. */
  screen = false;
  private sender: RtcSender | null = null;
  /** Closed (or flipped) while the camera was still opening: drop that one. */
  private turn = 0;

  async open(): Promise<boolean> {
    const mine = ++this.turn;
    try {
      const s = await rtc.camera(this.front);
      if (mine !== this.turn) {
        s.getTracks().forEach((t) => t.stop());
        return false;
      }
      this.swap(s, false);
      await this.push();
      return true;
    } catch {
      return false;
    }
  }

  /** Shares the screen instead of the camera. `onEnd`: stopped from Android's own bar. */
  async openScreen(onEnd: () => void): Promise<boolean> {
    const mine = ++this.turn;
    try {
      const s = await rtc.screen();
      if (mine !== this.turn) {
        s.getTracks().forEach((t) => t.stop());
        return false;
      }
      this.swap(s, true);
      s.getVideoTracks()[0]?.addEventListener?.('ended', () => this.local === s && onEnd());
      await this.push();
      return true;
    } catch {
      return false; // refused: whatever was on stays on
    }
  }

  private swap(next: RtcStream, screen: boolean) {
    const old = this.local;
    this.local = next;
    this.screen = screen;
    if (old && old !== next) old.getTracks().forEach((t) => t.stop());
  }

  async attach(sender: RtcSender) {
    this.sender = sender;
    await this.push();
  }

  /** That connection is closed (group calls open a new one each time). */
  detach() {
    this.sender = null;
  }

  async flip(): Promise<void> {
    if (!this.local || this.screen) return;
    const mine = ++this.turn;
    const next = await rtc.flipCamera(this.local, !this.front);
    if (mine !== this.turn) {
      if (next !== this.local) next.getTracks().forEach((t) => t.stop());
      return;
    }
    this.front = !this.front;
    if (next !== this.local) {
      this.local = next;
      await this.push();
    }
  }

  close() {
    this.turn += 1;
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
    this.screen = false;
    void this.sender?.replaceTrack(null).catch(() => undefined);
  }

  /** The call ended. */
  release() {
    this.sender = null;
    this.close();
    this.front = true;
  }

  private async push() {
    const t = this.local?.getVideoTracks()[0];
    if (!this.sender || !t) return;
    await this.sender.replaceTrack(t);
    await rtc.tuneVideo(this.sender).catch(() => undefined);
  }
}
