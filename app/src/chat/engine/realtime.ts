import type { GroupRoom } from '@/api/endpoints';
import { api, getAccessToken, refreshSession } from '@/api/client';
import { API_URL } from '@/config';

export type LiveEvent =
  | { type: 'ready' }
  | { type: 'message' }
  | { type: 'receipt' }
  | { type: 'typing'; from: string }
  | { type: 'presence'; user: string }
  /** Friends or friend requests changed. */
  | { type: 'friends' }
  /** The sticker library or a «توثيق» changed. */
  | { type: 'library' }
  /** Cloud chats: something changed in a chat (new message, read, deleted…). */
  | { type: 'chat'; peer: string; ev: string; data?: unknown }
  /** Group calls: ringing, who is in, ended. */
  | {
      type: 'group';
      ev: 'ring' | 'room' | 'stop' | 'answered' | 'end';
      room: GroupRoom | { id: string };
      from?: string;
      move?: string;
      dev?: string;
    }
  /** Call signalling (offer / answer… to every device of the account). */
  | {
      type: 'call';
      from: string;
      data: {
        callId: string;
        op: string;
        sdp?: string;
        video?: boolean;
        screen?: boolean;
        muted?: boolean;
        dev: string;
        at: number;
        elsewhere?: boolean;
      };
    };

/**
 * The live channel (WebSocket): "new message", "delivered", "typing…".
 * Carries no content. Reconnects with backoff.
 */
export class LiveChannel {
  private ws: WebSocket | null = null;
  private delay = 1000;
  private stopped = false;
  private paused = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  ready = false;

  constructor(private readonly onEvent: (e: LiveEvent) => void) {}

  private url() {
    if (API_URL) return `${API_URL.replace(/^http/, 'ws')}/api/chat/ws`;
    const loc = globalThis.location;
    return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/api/chat/ws`;
  }

  connect() {
    if (this.stopped || this.paused || this.ws) return;
    if (!getAccessToken()) {
      // The app just opened (or was offline): sign in first, then connect.
      refreshSession()
        .then((s) => s && this.connect())
        .catch(() => this.retry());
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url());
    } catch {
      this.retry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: getAccessToken() }));
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      let ev: LiveEvent;
      try {
        ev = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (ev.type === 'ready') {
        this.ready = true;
        this.delay = 1000;
      }
      this.onEvent(ev);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return; // an older socket closing after pause/resume
      this.ready = false;
      this.ws = null;
      // 4001 = the access token expired: any API call refreshes it.
      if (e.code === 4001) api('/api/c/chats').catch(() => undefined);
      this.retry();
    };
    ws.onerror = () => ws.close();
  }

  send(frame: object) {
    if (!this.ready || !this.ws) return false;
    this.ws.send(JSON.stringify(frame));
    return true;
  }

  stop() {
    this.stopped = true;
    this.ws?.close();
  }

  /**
   * In the background the channel is closed, so the server sees us offline
   * (last seen) and sends push notifications instead of live events.
   */
  pause() {
    this.paused = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.ws?.close();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.delay = 1000;
    this.connect();
  }

  private retry() {
    if (this.stopped || this.paused) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, this.delay);
    this.delay = Math.min(this.delay * 2, 30_000);
  }
}
