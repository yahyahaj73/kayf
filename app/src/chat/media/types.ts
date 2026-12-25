import { Platform } from 'react-native';
import type { MediaExtras } from '@/api/endpoints';

/** An attachment as it travels inside the encrypted message (the key never reaches the server). */
export type MediaKind = 'image' | 'video' | 'file' | 'voice' | 'videonote' | 'audio' | 'sticker';

export interface FileInfo extends MediaExtras {
  kind: MediaKind;
  name: string;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  duration?: number; // seconds
  /** View once: the friend can open it one time, then it disappears from both phones. */
  once?: boolean;
  /** Picked from the phone's gallery (not filmed in the app): the friend sees
   *  «تم رفع الصورة / الفيديو من الوسائط», like Snapchat. */
  fromGallery?: boolean;
  /** Server file id + one-off AES-256-GCM key and IV (base64) — set once uploaded. */
  fid?: string;
  key?: string;
  iv?: string;
}

/** Where the file is on this phone. */
export type FileState = 'local' | 'remote' | 'downloading' | 'failed' | 'viewed';

/** Cloud chats: up to 500 MB (sent in 2 MB pieces). */
export const MAX_FILE_BYTES = (Platform.OS === 'web' ? 500 : 1536) * 1024 * 1024;
export const MAX_FILE_TEXT = Platform.OS === 'web' ? '500 ميجا' : '1.5 جيجا';
/** Bigger than this, a phone keeps it as a file instead of loading it into memory. */
export const IN_MEMORY_BYTES = 30 * 1024 * 1024;

/** Something picked or recorded, ready to send. */
export interface Picked {
  bytes: Uint8Array;
  info: Omit<FileInfo, 'fid' | 'key' | 'iv'>;
  /** Where it can be shown on this phone (gallery picks), never sent. */
  uri?: string;
  /** Big files on phones: the content is in this file and `bytes` is empty. */
  file?: string;
}
