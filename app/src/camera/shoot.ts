import type { CameraView } from 'expo-camera';
import { KayfMedia } from '@modules/kayf-media';
import { KayfScreen } from '@modules/kayf-screen';
import { cleanJpeg, jpegSize } from '@/chat/media/jpeg';
import { bytesOf, contentOf } from '@/chat/media/pick';
import { MAX_FILE_BYTES, Picked } from '@/chat/media/types';
import type { Captured } from './captured';

/** Videos: up to 5 minutes. */
const MAX_SECONDS = 300;

/** Runs `fn` once and keeps the promise (started at capture time). */
function once<T>(fn: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | null = null;
  return () => (p ??= fn());
}

/**
 * A photo: the strongest resolution the phone gives apps, never re-encoded
 * (except past the camera's own zoom: `digital` > 1 = the middle of it).
 * Resolves at once with the frozen preview; the full-size file is saved in the
 * background, `saved` runs when the camera is free again.
 */
export async function shootPhoto(
  camera: CameraView,
  o: { digital: number; many: boolean; saved: () => void },
): Promise<Captured | null> {
  // The frozen preview and the real photo start together. A selfie stays the mirror
  // it was on the screen (`mirror` on the camera does the same to the file).
  const frozen = (KayfScreen?.snapshot(false, o.digital) ?? Promise.resolve(null)).catch(() => null);
  const taken = camera
    .takePictureAsync({ quality: 1, exif: false, skipProcessing: true, shutterSound: false })
    .then((p) => p?.uri ?? null)
    .catch(() => null)
    .finally(o.saved);
  const full =
    o.digital > 1.01 && KayfMedia
      ? taken.then((u) => (u ? KayfMedia!.zoomPhoto(u, o.digital).then((r) => r.uri) : null)).catch(() => null)
      : taken;
  const shot = await frozen;
  const preview = shot?.uri ?? (await full);
  if (!preview) return null;
  const read = async (): Promise<Picked> => {
    // The camera failed after all: the frozen preview is still a photo.
    const bytes = cleanJpeg(await bytesOf((await full) ?? preview));
    return {
      bytes,
      info: { kind: 'image', name: 'photo.jpg', mime: 'image/jpeg', size: bytes.length, ...jpegSize(bytes) },
    };
  };
  // Several shots: read one by one when they are sent, not all kept in memory.
  if (o.many) return { kind: 'image', preview, full, load: read };
  const load = once(read);
  void load().catch(() => undefined);
  return { kind: 'image', preview, full, load };
}

/**
 * A video until it is stopped. `steps`: digital zoom while filming (ms, factor…),
 * filled by the caller; baked in before the video is shown.
 */
export async function shootVideo(
  camera: CameraView,
  steps: () => number[],
  o: { baking: () => void; tooBig: () => void },
): Promise<Captured | null> {
  const started = Date.now();
  const r = await camera.recordAsync({ maxDuration: MAX_SECONDS, maxFileSize: MAX_FILE_BYTES });
  if (!r?.uri) return null;
  const duration = Math.round((Date.now() - started) / 1000);
  if (duration < 1) return null;
  let uri = r.uri;
  const zoom = steps();
  if (KayfMedia && zoom.some((v, i) => i % 2 === 1 && v > 1.01)) {
    o.baking();
    uri = (await KayfMedia.compose({ base: uri, image: false, zoom, keepAudio: true })).uri;
  }
  const load = once(async () => {
    const c = await contentOf(uri, null);
    return {
      bytes: c.bytes,
      file: c.file,
      info: { kind: 'video' as const, name: 'video.mp4', mime: 'video/mp4', size: c.size, duration },
    };
  });
  void load().catch(o.tooBig);
  return { kind: 'video', preview: uri, duration, load };
}
