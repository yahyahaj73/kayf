import { KayfMedia } from '@modules/kayf-media';
import type { ChatEngine } from '@/chat/cloud/engine';
import { keepPicked } from '@/chat/media/keep';
import { deleteMedia, mediaUri } from '@/chat/media/storage';
import type { Picked } from '@/chat/media/types';

/** «الذكريات» in «الخصوصية والأمان»: where ⬇ saves. Kept on this phone, per account. */
export type SavePlace = 'album' | 'memories' | 'both';
export const SAVE_PLACE_LABEL: Record<SavePlace, string> = {
  album: 'ألبوم الكاميرا',
  memories: 'الذكريات فقط',
  both: 'ألبوم الكاميرا والذكريات',
};
export const SAVED_TEXT: Record<SavePlace, string> = {
  album: 'انحفظت في ألبوم الكاميرا',
  memories: 'انحفظت في ذكرياتي',
  both: 'انحفظت في الألبوم وذكرياتي',
};

/** Android 10+: the gallery can be added to without a permission. */
export const albumWorks = () => !!KayfMedia?.hasAlbum?.() || process.env.EXPO_PUBLIC_EDIT_TEST === '1';

export function savePlace(engine: ChatEngine | null | undefined): SavePlace {
  return (albumWorks() && engine?.savePlace) || 'memories';
}

/** ⬇: saves where the person chose; returns where it went. */
export async function saveShot(engine: ChatEngine, p: Picked, at = Date.now()): Promise<SavePlace> {
  const place = savePlace(engine);
  if (place !== 'memories') await toAlbum(engine.userId, p, at);
  if (place === 'album') return place;
  try {
    await engine.memories.add(p, at);
    return place;
  } catch (e) {
    // No network: the copy in the album is safe, so it isn't a failure.
    if (place === 'both') return 'album';
    throw e;
  }
}

async function toAlbum(userId: string, p: Picked, at: number) {
  const local = await keepPicked(userId, `album-${at}-${Math.round(Math.random() * 1e6)}`, p);
  try {
    await KayfMedia?.saveToAlbum?.(await mediaUri(local), p.info.mime, at);
  } finally {
    await deleteMedia(local);
  }
}
