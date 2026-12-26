import type { Badge } from '@/api/endpoints';
import type { Kinds, ReplyPreview } from '../kinds';
import type { FileInfo, FileState } from '../media/types';

/** Shared types and limits of the chat engine. */

export type MessageStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface ChatMessage extends Kinds {
  id: string; // the sender's id (clientId)
  peer: string;
  mine: boolean;
  kind: 'text' | 'system' | 'file' | 'call' | 'contact' | 'place' | 'list' | 'sticker';
  text: string | null; // null = deleted
  at: number; // sender's time (ms)
  status?: MessageStatus; // mine only
  read?: boolean; // theirs only: I have read it
  deleted?: boolean;
  /** Attachments only. */
  file?: FileInfo;
  fileState?: FileState;
  /** Where the decrypted file is on this phone. */
  local?: string;
  /** «مؤقت المحادثة»: removed from this phone at this time (sender's clock + timer). */
  expiresAt?: number;
  /** Forwarded from another chat: shows «مُحوَّلة» (never who wrote it first). */
  forwarded?: boolean;
  /** A reply to a story: shows «ردّ على القصة». */
  storyReply?: boolean;
  /** A call line («📞 مكالمة صوتية · 3:12», «مكالمة فائتة»…). Each phone writes its own. */
  call?: CallRecord;
  /** Cloud chats: the server's message id (set once it is on the server). */
  sid?: string;
  /** Forwarded: who wrote it first (when their privacy allows) and a link to them. */
  fwdName?: string;
  fwdUser?: string;
  fwdUsername?: string;
  /** «رد»: what it answers (absent when that message is gone). */
  reply?: ReplyPreview;
  /** «معدّلة». */
  edited?: boolean;
}

export type CallOutcome = 'done' | 'missed' | 'rejected' | 'busy' | 'cancelled' | 'failed';

export interface CallRecord {
  video: boolean;
  outcome: CallOutcome;
  /** Seconds talked (done only). */
  dur?: number;
}

export interface Conversation {
  badge?: Badge | null;
  peer: string;
  name: string;
  username: string;
  lastText: string;
  lastAt: number;
  lastMine: boolean;
  lastStatus?: MessageStatus;
  unread: number;
  /** How many messages the chat has (ranks «إرسال إلى…»). */
  count?: number;
  /** Their account was deleted. */
  deleted?: boolean;
  color?: string | null;
  avatarV?: number | null;
  /** Cloud chats: pinned (time), archived, muted, marked unread. */
  pinnedAt?: number | null;
  archived?: boolean;
  /** «قفل المحادثة»: only behind the fingerprint / code. */
  locked?: boolean;
  /** «الرسائل المحفوظة». */
  saved?: boolean;
  /** A friend without messages yet: when we became friends. */
  newSince?: number;
  muted?: boolean;
  markedUnread?: boolean;
}

/** What travels inside the encryption. */
export type Payload =
  | { v: 1; t: 'text'; id: string; text: string; at: number; fwd?: true; storyReply?: true }
  | { v: 1; t: 'read'; ids: string[]; at: number }
  | { v: 1; t: 'delete'; id: string; at: number }
  | { v: 1; t: 'file'; id: string; at: number; file: FileInfo; fwd?: true }
  /** A view-once attachment was opened: it disappears from both phones. */
  | { v: 1; t: 'viewed'; id: string; at: number }
  /** The friend took a screenshot / recorded the screen of this chat. */
  | { v: 1; t: 'capture'; id: string; at: number; what: Capture; story?: true }
  /** A new story for me (key + metadata; the bytes are on the server, encrypted). */
  | {
      v: 1;
      t: 'story';
      id: string;
      sid: string;
      at: number;
      expiresAt: number;
      kind: 'image' | 'video' | 'text';
      key?: string;
      iv?: string;
      mime?: string;
      width?: number;
      height?: number;
      duration?: number;
      text?: string;
      bg?: [string, string];
      /** Picked from the phone's gallery → «تم رفع … من الوسائط». */
      gallery?: boolean;
    }
  /** The friend deleted a story. */
  | { v: 1; t: 'story_del'; id: string; sid: string; at: number }
  /** Call signalling (WebRTC offer / answer inside the encryption, so nobody can sit in the middle). */
  | {
      v: 1;
      t: 'call';
      id: string; // the call id
      op: CallOp;
      at: number;
      sdp?: string;
      video?: boolean;
      /** `cam`: the picture is a shared screen. */
      screen?: boolean;
      /** `mute`: the microphone is off. */
      muted?: boolean;
    }
  /**
   * «Let's start over»: sent on a brand-new session after a message from this
   * friend could not be decrypted, so both phones move to a working session.
   */
  | { v: 1; t: 'repair'; id: string; at: number }
  /** «مؤقت المحادثة» / «تعطيل المشاركة» changed (shared by both phones). */
  | { v: 1; t: 'settings'; id: string; at: number; timer?: number | null; noShare?: boolean };

export interface ChatSettings {
  /** Disappear after (ms), counted from when each new message was sent; null = off. */
  timer: number | null;
  /** Both sides: screenshots black (Android), no copying. */
  noShare: boolean;
  /** Turned on by me / by the friend: each side can only turn off its own. */
  noShareMine?: boolean;
  noShareTheirs?: boolean;
  /** When this was last changed (newest change wins). */
  at: number;
}

export type Capture = 'screenshot' | 'recording';

export type CallOp = 'offer' | 'answer' | 'ringing' | 'reject' | 'busy' | 'hangup' | 'cam' | 'mute';

/** Notices shown in the chat (the owner's wording for the friend's side). */
export const CAPTURE_TEXT: Record<Capture, { mine: string; theirs: string }> = {
  screenshot: { mine: 'حاولت التقاط الشاشة', theirs: 'حاول التقاط الشاشة' },
  recording: { mine: 'حاولت تسجيل الشاشة', theirs: 'حاول تسجيل الشاشة' },
};

/** The same notices about a story (shown in the chat with its owner). */
export const STORY_CAPTURE_TEXT: Record<Capture, { mine: string; theirs: string }> = {
  screenshot: { mine: 'التقطت شاشة قصته', theirs: 'التقط شاشة قصتك' },
  recording: { mine: 'سجّلت شاشة قصته', theirs: 'سجّل شاشة قصتك' },
};

export interface AccountRecord {
  pickleKey: string;
  account: string;
  curve25519: string;
  ed25519: string;
  deviceId: string | null;
}

export interface PeerRecord {
  deviceId: string | null;
  identityKey: string;
  signingKey: string | null;
  sessions: string[]; // newest / last used first
}

export interface OutboxItem {
  peer: string;
  clientId: string;
  payload: Payload;
  tries: number;
}

export type { FileInfo, FileState };

/** «حذف للجميع»: my own messages, within 2 days (like WhatsApp). */
export const DELETE_FOR_EVERYONE_MS = 48 * 60 * 60_000;
export const MAX_TEXT = 4000;
export const KEY_TARGET = 30;
export const IDENTITY_CHANGED = 'تغيّر رمز الأمان لهذا الصديق (جوال جديد أو إعادة تثبيت).';
