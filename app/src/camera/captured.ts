import type { Picked } from '@/chat/media/types';

export interface Captured {
  kind: 'image' | 'video';
  /** Shown at once: a photo's frozen preview, or the video file. */
  preview?: string;
  /** Photos: the full-size file, a moment later (replaces the preview). */
  full?: Promise<string | null>;
  /** Videos: seconds. */
  duration?: number;
  /** The bytes to send / save, prepared in the background right after the shot. */
  load: () => Promise<Picked>;
}
