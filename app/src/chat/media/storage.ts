import { Directory, File, Paths } from 'expo-file-system';
import { IN_MEMORY_BYTES } from './types';

/**
 * Decrypted attachments on this phone: the app's private files folder (other
 * apps can't read it, and Android encrypts it). One folder per account.
 */
function dir(userId: string) {
  const d = new Directory(Paths.document, 'chat-media', userId);
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

const safe = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, '');

// Players pick the decoder partly by file extension, so keep the right one.
const EXT: Record<string, string> = {
  'audio/mp4': '.m4a',
  'audio/m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/mpeg': '.mp3',
  'audio/ogg': '.ogg',
  'audio/webm': '.webm',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

/** Copies a file (a big video…) into the media folder; returns the local reference. */
export async function saveMediaFile(userId: string, id: string, src: string, mime?: string): Promise<string> {
  const f = new File(dir(userId), safe(id) + (mime ? (EXT[mime] ?? '') : ''));
  if (f.exists) f.delete();
  await new File(src).copy(f);
  return f.uri;
}

/** Saves bytes; returns the local reference stored in the message. */
export async function saveMedia(userId: string, id: string, bytes: Uint8Array, mime?: string): Promise<string> {
  const f = new File(dir(userId), safe(id) + (mime ? (EXT[mime] ?? '') : ''));
  if (f.exists) f.delete();
  f.create();
  await f.write(bytes);
  return f.uri;
}

/** What to send from the media folder: big files stay files (never in memory). */
export async function mediaContent(local: string): Promise<{ bytes: Uint8Array; file?: string; size: number }> {
  const size = new File(local).size ?? 0;
  if (size > IN_MEMORY_BYTES) return { bytes: new Uint8Array(0), file: local, size };
  return { bytes: await readMedia(local), size };
}

export async function readMedia(local: string): Promise<Uint8Array> {
  return new File(local).bytes();
}

/** A URI the image / video / audio players can open. */
export async function mediaUri(local: string): Promise<string> {
  return local;
}

export async function deleteMedia(local: string | undefined) {
  if (!local) return;
  try {
    const f = new File(local);
    if (f.exists) f.delete();
  } catch {
    /* already gone */
  }
}
