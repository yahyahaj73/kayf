import type { Picked } from '@/chat/media/types';

/**
 * A photo / video (or several shots) on its way to «إرسال إلى…» (kept in
 * memory only). Each of `files` gives its bytes, prepared in the background.
 */
export interface Outgoing {
  kind: 'image' | 'video';
  preview?: string;
  files: (() => Promise<Picked>)[];
  /** «مرة واحدة» for the friends picked (stories ignore it). */
  once: boolean;
  /** Called after a successful send (e.g. the camera goes back to shooting). */
  done?: () => void;
}

let current: Outgoing | null = null;
export const setOutgoing = (o: Outgoing | null) => {
  current = o;
};
export const peekOutgoing = () => current;
