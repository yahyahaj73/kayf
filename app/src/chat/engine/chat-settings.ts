import { randomId } from '@/crypto/random';
import { KV } from '../kv';
import { Attachments } from './attachments';
import { MessageStore } from './store';
import { ChatSettings, Payload } from './types';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** «مؤقت المحادثة» choices, off first. */
export const TIMER_OPTIONS: { ms: number | null; label: string }[] = [
  { ms: null, label: 'إيقاف' },
  { ms: HOUR, label: 'ساعة' },
  { ms: DAY, label: 'يوم' },
  { ms: 7 * DAY, label: 'أسبوع' },
  { ms: 30 * DAY, label: 'شهر' },
  { ms: 182 * DAY, label: '6 شهور' },
  { ms: 365 * DAY, label: 'سنة' },
];
const ALLOWED = new Set(TIMER_OPTIONS.map((o) => o.ms));
export const timerLabel = (ms: number | null) => TIMER_OPTIONS.find((o) => o.ms === ms)?.label ?? '';

export const DEFAULT_SETTINGS: ChatSettings = { timer: null, noShare: false, at: 0 };

type Change = { timer?: number | null; noShare?: boolean };

function noticeText(change: Change, mine: boolean): string[] {
  const out: string[] = [];
  if (change.timer !== undefined) {
    out.push(
      change.timer === null
        ? mine
          ? 'أوقفت مؤقت المحادثة'
          : 'أوقف مؤقت المحادثة'
        : `${mine ? 'فعّلت' : 'فعّل'} مؤقت المحادثة: ${timerLabel(change.timer)}`,
    );
  }
  if (change.noShare !== undefined) {
    out.push(
      change.noShare
        ? mine
          ? 'عطّلت المشاركة في هذه المحادثة'
          : 'عطّل المشاركة في هذه المحادثة'
        : mine
          ? 'سمحت بالمشاركة في هذه المحادثة'
          : 'سمح بالمشاركة في هذه المحادثة',
    );
  }
  return out;
}

/**
 * Per-chat settings shared by both phones (they travel encrypted, newest wins):
 *   timer    messages disappear from both phones this long after they were sent
 *            (new messages only, like Telegram)
 *   noShare  both sides: screenshots / recordings come out black, no copying
 * Stored as  set:<peer>.
 */
export class ChatSettingsStore {
  private cache = new Map<string, ChatSettings>();

  constructor(
    private readonly kv: KV,
    private readonly store: MessageStore,
    private readonly files: Attachments,
  ) {}

  async load() {
    for (const { key, value } of await this.kv.list<ChatSettings>('set:')) {
      const peer = key.slice(4);
      this.cache.set(peer, value);
      this.store.timers.set(peer, value.timer);
    }
  }

  get(peer: string): ChatSettings {
    return this.cache.get(peer) ?? DEFAULT_SETTINGS;
  }

  /** Applies a change (mine or the friend's) and writes the system line. False = older than what we have. */
  async apply(peer: string, change: Change, at: number, mine: boolean): Promise<boolean> {
    const clean: Change = {};
    if (change.timer !== undefined && ALLOWED.has(change.timer)) clean.timer = change.timer;
    if (typeof change.noShare === 'boolean') clean.noShare = change.noShare;
    const cur = this.get(peer);
    if (at < cur.at || (clean.timer === undefined && clean.noShare === undefined)) return false;
    if (clean.timer === cur.timer) delete clean.timer;
    if (clean.noShare === cur.noShare) delete clean.noShare;
    const next: ChatSettings = { ...cur, ...clean, at };
    this.cache.set(peer, next);
    this.store.timers.set(peer, next.timer);
    await this.kv.set(`set:${peer}`, next);
    for (const text of noticeText(clean, mine)) {
      await this.store.save({ id: randomId(), peer, mine, kind: 'system', text, at, read: true });
    }
    await this.store.touch(peer);
    return true;
  }

  payload(change: Change): Extract<Payload, { t: 'settings' }> {
    return { v: 1, t: 'settings', id: randomId(), at: Date.now(), ...change };
  }

  /** Removes messages whose timer ran out (both phones do the same). True if anything went. */
  async expire(now = Date.now()): Promise<boolean> {
    let any = false;
    for (const conv of await this.store.conversations()) {
      let changed = false;
      for (const m of await this.store.messages(conv.peer)) {
        if (m.expiresAt && m.expiresAt <= now) {
          await this.files.forget(m);
          await this.store.remove(conv.peer, m.id);
          changed = true;
        }
      }
      if (changed) {
        await this.store.touch(conv.peer);
        any = true;
      }
    }
    return any;
  }
}
