import type { Picked } from '@/chat/media/types';

/**
 * A photo / video on its way to «قصتي» (kept in memory only). `load` gives the
 * bytes (the camera prepares them in the background while the user decides).
 */
export interface PendingStory {
  kind: 'image' | 'video';
  /** Shown in the composer: the photo / video file. */
  preview?: string;
  load: () => Promise<Picked>;
}

let pending: PendingStory | null = null;
export const setPendingStory = (p: PendingStory | null) => {
  pending = p;
};
export const takePendingStory = () => {
  const p = pending;
  pending = null;
  return p;
};
export const peekPendingStory = () => pending;
