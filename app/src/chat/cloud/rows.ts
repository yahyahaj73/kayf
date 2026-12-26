import type { CloudMessage } from '@/api/endpoints';
import type { ChatMessage } from '../engine/types';
import type { CloudFiles } from './files';
import type { OutItem } from './outbox';

/** My own lines in the chat, from my side («حاولت…» instead of «حاول…»). */
const MINE_SYSTEM: Record<string, string> = {
  'حاول التقاط الشاشة': 'حاولت التقاط الشاشة',
  'حاول تسجيل الشاشة': 'حاولت تسجيل الشاشة',
  'التقط شاشة قصتك': 'التقطت شاشة قصته',
  'سجّل شاشة قصتك': 'سجّلت شاشة قصته',
};
function systemText(text: string, mine: boolean) {
  if (!mine) return text;
  if (MINE_SYSTEM[text]) return MINE_SYSTEM[text];
  return text
    .replace(/^فعّل /, 'فعّلت ')
    .replace(/^أوقف /, 'أوقفت ')
    .replace(/^غيّر /, 'غيّرت ')
    .replace(/ من جهته$/, ' من جهتك');
}

export interface MessageContext {
  me: string;
  peer: string;
  /** The friend has read up to this time. */
  peerReadAt: number;
  files: CloudFiles;
  /** Withdrawn by the administration. */
  gone: (stickerId: string) => boolean;
}

/** A message of the server as the screens show it. */
export function toMessage(m: CloudMessage, ctx: MessageContext): ChatMessage {
  const mine = m.sender === ctx.me;
  const f = m.file;
  const local = f ? ctx.files.localOf(f.id) : undefined;
  return {
    id: m.clientId,
    sid: m.id,
    peer: ctx.peer,
    mine,
    kind: m.sticker && ctx.gone(m.sticker.id) ? 'text' : m.kind,
    text: m.kind === 'system' ? systemText(m.system ?? '', mine) : (m.text ?? ''),
    at: m.at,
    status: mine ? (m.at <= ctx.peerReadAt ? 'read' : 'sent') : undefined,
    read: mine ? undefined : true,
    file: f
      ? {
          kind: f.kind,
          name: f.name,
          mime: f.mime,
          size: f.size,
          width: f.width,
          height: f.height,
          duration: f.duration,
          once: f.once,
          fromGallery: f.gallery,
          link: f.link,
          seconds: f.seconds,
          sound: f.sound,
          fid: f.id,
        }
      : undefined,
    fileState: f
      ? m.viewed
        ? 'viewed'
        : local
          ? 'local'
          : ctx.files.isDownloading(f.id)
            ? 'downloading'
            : 'remote'
      : undefined,
    local: m.viewed ? undefined : local,
    expiresAt: m.expiresAt ?? undefined,
    forwarded: m.fwd ? true : undefined,
    fwdName: m.fwd?.name,
    fwdUser: m.fwd?.userId,
    fwdUsername: m.fwd?.username,
    storyReply: m.storyReply,
    call: m.call,
    reply: m.reply,
    edited: m.editedAt ? true : undefined,
    contact: m.contact,
    place: m.place,
    list: m.list,
    sticker: m.sticker && ctx.gone(m.sticker.id) ? undefined : m.sticker,
    emojis: m.emojis?.filter((e) => !ctx.gone(e.id)),
    reactions: m.reactions?.map((r) => (r.ref && ctx.gone(r.ref.id) ? { ...r, ref: undefined } : r)),
  };
}

/** A message still waiting on this phone. */
export function outMessage(o: OutItem): ChatMessage {
  return {
    id: o.clientId,
    peer: o.peer,
    mine: true,
    kind: o.file ? 'file' : (o.shown?.kind ?? 'text'),
    text: o.text ?? o.shown?.text ?? '',
    ...o.shown?.body,
    emojis: o.emojis,
    reply: o.reply,
    at: o.at,
    status: o.failed ? 'failed' : 'pending',
    storyReply: o.storyReply,
    forwarded: o.forwardOf ? true : undefined,
    file: o.file
      ? {
          kind: o.file.kind,
          name: o.file.name,
          mime: o.file.mime,
          size: o.file.size,
          width: o.file.width,
          height: o.file.height,
          duration: o.file.duration,
          once: o.file.once,
          fromGallery: o.file.gallery,
          link: o.file.link,
          seconds: o.file.seconds,
          sound: o.file.sound,
        }
      : undefined,
    fileState: o.file ? 'local' : undefined,
    local: o.file?.local,
  };
}
