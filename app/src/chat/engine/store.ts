import { randomId } from '@/crypto/random';
import { KV } from '../kv';
import { ChatMessage, Conversation } from './types';

/** One line for the conversation list. */
export function callLabel(m: ChatMessage): string {
  const c = m.call!;
  const kind = c.video ? 'مكالمة فيديو' : 'مكالمة صوتية';
  const icon = c.video ? '📹' : '📞';
  if (c.outcome === 'done') {
    const d = c.dur ?? 0;
    return `${icon} ${kind} · ${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}`;
  }
  if (c.outcome === 'missed' && m.mine) return `${icon} ${kind} · لم يرد`;
  // A call the caller cancelled before I answered is a missed call for me (like Telegram).
  if (c.outcome === 'missed' || (c.outcome === 'cancelled' && !m.mine))
    return `${icon} ${c.video ? 'مكالمة فيديو فائتة' : 'مكالمة فائتة'}`;
  if (c.outcome === 'rejected') return m.mine ? `${icon} ${kind} · لم يرد` : `${icon} ${kind} · رفضتها`;
  if (c.outcome === 'busy') return `${icon} ${kind} · مشغول`;
  if (c.outcome === 'failed') return `${icon} ${kind} · تعذّر الاتصال`;
  return `${icon} ${kind} · ألغيت`;
}

export function previewOf(m: ChatMessage): string {
  if (m.kind === 'call' && m.call) return callLabel(m);
  if (m.deleted || (m.text === null && m.kind !== 'file')) return 'تم حذف هذه الرسالة';
  if (m.kind === 'sticker') return `${m.text ?? ''} ملصق`.trim();
  if (m.kind !== 'file' || !m.file) return m.text ?? '';
  if (m.fileState === 'viewed') return m.file.kind === 'voice' ? '🎤 رسالة صوتية (تم العرض)' : '🔂 تم العرض';
  const once = m.file.once ? '🔂 ' : '';
  const label = {
    image: '📷 صورة',
    video: '🎬 فيديو',
    file: `📎 ${m.file.name}`,
    voice: '🎤 رسالة صوتية',
    videonote: '📹 رسالة فيديو',
    audio: `🎵 ${m.file.name}`,
    sticker: '🙂 ملصق',
  }[m.file.kind];
  return once + label;
}

/**
 * Messages and conversation rows in the encrypted local store.
 *   msg:<peer>:<time>:<id>   a message (sorted by time)
 *   mid:<peer>:<id>          → its msg: key
 *   conv:<peer>              the conversation row
 */
const pad = (n: number) => String(n).padStart(15, '0');
export const sortKey = (at: number, id: string) => `${pad(at)}:${id}`;
const msgKey = (peer: string, at: number, id: string) => `msg:${peer}:${sortKey(at, id)}`;

export type ConversationRow = Omit<Conversation, 'name' | 'username'>;

export class MessageStore {
  /** «مؤقت المحادثة» per chat (kept up to date by ChatSettingsStore). */
  readonly timers = new Map<string, number | null>();

  constructor(private readonly kv: KV) {}

  /** Expired messages are hidden at once (the sweep removes them a little later). */
  messages(peer: string): Promise<ChatMessage[]> {
    const now = Date.now();
    return this.kv
      .list<ChatMessage>(`msg:${peer}:`)
      .then((rows) => rows.map((r) => r.value).filter((m) => !m.expiresAt || m.expiresAt > now));
  }

  conversations(): Promise<ConversationRow[]> {
    return this.kv.list<ConversationRow>('conv:').then((rows) => rows.map((r) => r.value));
  }

  async save(m: ChatMessage) {
    const timer = this.timers.get(m.peer);
    if (timer && m.kind !== 'system' && !m.expiresAt) m = { ...m, expiresAt: m.at + timer };
    const key = msgKey(m.peer, m.at, m.id);
    await this.kv.set(key, m);
    await this.kv.set(`mid:${m.peer}:${m.id}`, key);
  }

  async find(peer: string, id: string) {
    const key = await this.kv.get<string>(`mid:${peer}:${id}`);
    if (!key) return null;
    const m = await this.kv.get<ChatMessage>(key);
    return m ? { key, m } : null;
  }

  /** Applies `change`; returning null leaves the message as it is. */
  async update(peer: string, id: string, change: (m: ChatMessage) => ChatMessage | null) {
    const found = await this.find(peer, id);
    if (!found) return;
    const next = change(found.m);
    if (next) await this.kv.set(found.key, next);
  }

  async remove(peer: string, id: string) {
    const found = await this.find(peer, id);
    if (!found) return;
    await this.kv.del(found.key);
    await this.kv.del(`mid:${peer}:${id}`);
  }

  async removeConversation(peer: string) {
    for (const { key, value } of await this.kv.list<ChatMessage>(`msg:${peer}:`)) {
      await this.kv.del(key);
      await this.kv.del(`mid:${peer}:${value.id}`);
    }
    await this.kv.del(`conv:${peer}`);
  }

  systemNotice(peer: string, text: string) {
    return this.save({
      id: randomId(),
      peer,
      mine: false,
      kind: 'system',
      text,
      at: Date.now(),
      read: true,
    });
  }

  /** Recomputes a conversation's row from its messages. */
  async touch(peer: string) {
    const msgs = await this.messages(peer);
    const last = msgs.at(-1);
    if (!last) {
      await this.kv.del(`conv:${peer}`);
      return;
    }
    await this.kv.set(`conv:${peer}`, {
      peer,
      lastText: previewOf(last),
      lastAt: last.at,
      lastMine: last.mine,
      lastStatus: last.status,
      unread: msgs.filter((m) => !m.mine && m.kind !== 'system' && !m.read && !m.deleted).length,
      count: msgs.filter((m) => m.kind !== 'system').length,
    } satisfies ConversationRow);
  }
}
