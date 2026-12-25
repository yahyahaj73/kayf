import { KayfMedia } from '@modules/kayf-media';

/** Joins voice recordings and keeps start..end (ms; end 0 = to the end). */
export async function cutAudio(inputs: string[], startMs: number, endMs: number) {
  if (!KayfMedia) throw new Error('NO_NATIVE');
  const r = await KayfMedia.cutAudio(inputs, startMs, endMs);
  return { ...r, mime: 'audio/mp4', name: 'voice.m4a' };
}
