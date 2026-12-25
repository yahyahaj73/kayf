import { KayfMedia } from '@modules/kayf-media';
import { contentOf } from '@/chat/media/pick';
import type { Picked } from '@/chat/media/types';
import type { EditSound } from './types';

/** Bigger photos are only shrunk when something is drawn on them. */
const MAX_SIDE = 4096;
/** A photo with a sound becomes a video: this long unless a timer is set. */
const PHOTO_SOUND_S = 10;

export interface ExportInput {
  kind: 'image' | 'video';
  /** The photo / video file now (cropped, enhanced…). */
  uri: string;
  /** Changed from what the camera saved (crop, enhance). */
  changed: boolean;
  /** Key of the held text / stickers / drawing. */
  overlay: string | null;
  aspect: number;
  speed: number;
  muted: boolean;
  sound: EditSound | null;
  seconds: number | null;
  link: string | null;
  original: () => Promise<Picked>;
}

/** Makes the final photo / video on the phone. Untouched ones go out exactly as the camera saved them. */
export async function exportMedia(o: ExportInput): Promise<Picked> {
  const extras = {
    link: o.link ?? undefined,
    sound: o.sound ? { title: o.sound.title, id: o.sound.id } : undefined,
  };
  const video = o.kind === 'video';
  const compose = o.sound || (video && (o.overlay || o.speed !== 1 || o.muted));
  if (KayfMedia && compose) {
    // A photo is first made as big as the video: a 50 MP one would be too much for the encoder.
    const still = video ? null : await KayfMedia.bakePhoto(o.uri, o.overlay, o.overlay ? o.aspect : 0, 3840);
    const r = await KayfMedia.compose({
      base: still?.uri ?? o.uri,
      image: !video,
      imageMs: (o.seconds ?? PHOTO_SOUND_S) * 1000,
      overlay: (!still && o.overlay) || undefined,
      // Only crop to the screen when something was placed on it.
      aspect: !still && o.overlay ? o.aspect : undefined,
      speed: o.speed,
      sound: o.sound?.uri,
      soundStartMs: o.sound?.startMs,
      keepAudio: !o.muted,
    });
    const c = await contentOf(r.uri, r.size);
    return {
      bytes: c.bytes,
      file: c.file,
      uri: r.uri,
      info: {
        kind: 'video',
        name: 'video.mp4',
        mime: 'video/mp4',
        size: c.size,
        width: r.width,
        height: r.height,
        duration: Math.max(1, Math.round(r.durationMs / 1000)),
        ...extras,
      },
    };
  }
  const seconds = video ? undefined : (o.seconds ?? undefined);
  if (KayfMedia && !video && (o.overlay || o.changed)) {
    const r = await KayfMedia.bakePhoto(o.uri, o.overlay, o.overlay ? o.aspect : 0, MAX_SIDE);
    const c = await contentOf(r.uri, null);
    return {
      bytes: c.bytes,
      file: c.file,
      uri: r.uri,
      info: {
        kind: 'image',
        name: 'photo.jpg',
        mime: 'image/jpeg',
        size: c.size,
        width: r.width,
        height: r.height,
        seconds,
        ...extras,
      },
    };
  }
  const p = await o.original();
  return { ...p, info: { ...p.info, seconds, ...extras } };
}
