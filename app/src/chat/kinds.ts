import type { CloudFileRef } from '@/api/endpoints';

/** What a message carries besides text and files (the same shape as the server's). */

export const SAVED_NAME = 'الرسائل المحفوظة';

export interface ContactCard {
  name: string;
  phone?: string;
  userId?: string;
  username?: string;
}
export interface Place {
  lat: number;
  lng: number;
  acc?: number;
  live?: { until: number; at: number; ended?: boolean };
}
export interface Checklist {
  title: string;
  items: { id: string; text: string; done: boolean }[];
}
export interface Sticker {
  id: string;
  pack: string;
  emoji: string;
  kind: 'static' | 'animated' | 'video';
  width: number;
  height: number;
}
export interface StickerPack {
  name: string;
  title: string;
  stickers: Sticker[];
}
/** The message an answer answers. */
export interface ReplyPreview {
  id: string;
  clientId: string;
  sender: string;
  kind: string;
  text?: string;
  file?: CloudFileRef['kind'];
}
export interface Kinds {
  contact?: ContactCard;
  place?: Place;
  list?: Checklist;
  sticker?: Sticker;
}
/** What is sent for each kind. */
export interface KindInput {
  contact?: { name: string; phone: string } | { userId: string };
  place?: { lat: number; lng: number; acc?: number; minutes?: number };
  list?: { title: string; items: string[] };
  sticker?: string;
}

export const LIVE_CHOICES = [
  { minutes: 15, label: '15 دقيقة' },
  { minutes: 60, label: 'ساعة' },
  { minutes: 480, label: '8 ساعات' },
];

const FILE_LABEL: Record<CloudFileRef['kind'], string> = {
  image: '📷 صورة',
  video: '🎬 فيديو',
  voice: '🎤 رسالة صوتية',
  videonote: '📹 رسالة فيديو',
  audio: '🎵 موسيقى',
  sticker: 'ملصق',
  file: '📎 ملف',
};

/** One line for an answer's strip. */
export function replyLine(r: ReplyPreview): string {
  if (r.file) return FILE_LABEL[r.file];
  if (r.kind === 'sticker') return `${r.text ?? ''} ملصق`.trim();
  if (r.kind === 'call') return '📞 مكالمة';
  return (r.text ?? '').split('\n')[0]!;
}
