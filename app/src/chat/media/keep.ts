import { Picked } from './types';
import { saveMedia, saveMediaFile } from './storage';

/** Keeps something picked or filmed in the media folder (from memory or from its file). */
export function keepPicked(userId: string, id: string, p: Picked): Promise<string> {
  return p.file && p.bytes.length === 0
    ? saveMediaFile(userId, id, p.file, p.info.mime)
    : saveMedia(userId, id, p.bytes, p.info.mime);
}

/** The size of what was picked (big files are not in memory). */
export const pickedSize = (p: Picked) => p.bytes.length || p.info.size;
