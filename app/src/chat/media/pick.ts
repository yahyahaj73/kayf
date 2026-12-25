import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { cleanJpeg } from './jpeg';
import { IN_MEMORY_BYTES, MAX_FILE_BYTES, Picked } from './types';

/**
 * Choosing what to send. Android uses the system Photo Picker and the system
 * file picker (no storage permission at all); the browser uses its own picker.
 */
export class TooLargeError extends Error {
  constructor() {
    super('FILE_TOO_LARGE');
  }
}

export async function bytesOf(uri: string, webFile?: Blob | null): Promise<Uint8Array> {
  if (webFile) return new Uint8Array(await webFile.arrayBuffer());
  if (Platform.OS === 'web') return new Uint8Array(await (await fetch(uri)).arrayBuffer());
  return new File(uri).bytes();
}

/** Phones: a big file stays a file (never loaded into memory); small ones are read. */
export async function contentOf(
  uri: string,
  size: number | null | undefined,
  webFile?: Blob | null,
): Promise<{ bytes: Uint8Array; file?: string; size: number }> {
  if (Platform.OS !== 'web') {
    const n = size || new File(uri).size || 0;
    if (n > MAX_FILE_BYTES) throw new TooLargeError();
    if (n > IN_MEMORY_BYTES) return { bytes: new Uint8Array(0), file: uri, size: n };
  }
  const bytes = await bytesOf(uri, webFile);
  if (bytes.length > MAX_FILE_BYTES) throw new TooLargeError();
  return { bytes, size: bytes.length };
}

/** Formats every phone and browser can show as they are. */
const AS_IS = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Photos and videos from the gallery. */
export async function pickPhotoOrVideo(): Promise<Picked | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: 1, exif: false });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  if (a.type === 'video') {
    const c = await contentOf(a.uri, a.fileSize, a.file);
    return {
      bytes: c.bytes,
      file: c.file,
      uri: a.uri,
      info: {
        fromGallery: true,
        kind: 'video',
        name: a.fileName ?? 'video.mp4',
        mime: a.mimeType ?? 'video/mp4',
        size: c.size,
        width: a.width,
        height: a.height,
        duration: a.duration ? Math.round(a.duration / 1000) : undefined,
      },
    };
  }
  // The original photo: never resized. Location and camera details are removed.
  const mime = (a.mimeType ?? '').toLowerCase().replace('image/jpg', 'image/jpeg');
  if (AS_IS.has(mime)) {
    const c = await contentOf(a.uri, a.fileSize, a.file);
    const bytes = mime === 'image/jpeg' ? cleanJpeg(c.bytes) : c.bytes;
    return {
      bytes,
      file: c.file,
      uri: a.uri,
      info: {
        fromGallery: true,
        kind: 'image',
        name: mime === 'image/png' ? 'photo.png' : mime === 'image/webp' ? 'photo.webp' : 'photo.jpg',
        mime,
        size: c.file ? c.size : bytes.length,
        width: a.width,
        height: a.height,
      },
    };
  }
  // HEIC and others: same size, saved as a JPEG others can open.
  const jpg = await ImageManipulator.manipulateAsync(a.uri, [], {
    compress: 0.95,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  const c = await contentOf(jpg.uri, null);
  return {
    bytes: c.bytes,
    file: c.file,
    uri: jpg.uri,
    info: {
      fromGallery: true,
      kind: 'image',
      name: 'photo.jpg',
      mime: 'image/jpeg',
      size: c.size,
      width: jpg.width,
      height: jpg.height,
    },
  };
}

/** «موسيقى»: a sound file; plays inside the chat. */
export async function pickMusic(): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  const c = await contentOf(a.uri, a.size, a.file);
  return {
    bytes: c.bytes,
    file: c.file,
    info: { kind: 'audio', name: a.name ?? 'music.mp3', mime: a.mimeType ?? 'audio/mpeg', size: c.size },
  };
}

/** Any file (documents, archives, audio…). */
export async function pickAnyFile(): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  const c = await contentOf(a.uri, a.size, a.file);
  return {
    bytes: c.bytes,
    file: c.file,
    info: { kind: 'file', name: a.name ?? 'file', mime: a.mimeType ?? 'application/octet-stream', size: c.size },
  };
}
