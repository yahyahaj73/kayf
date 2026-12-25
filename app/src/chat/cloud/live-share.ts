import { cloudApi } from '@/api/endpoints';
import { API_URL } from '@/config';
import { randomId } from '@/crypto/random';
import { KayfPlace } from '@modules/kayf-place';
import type { CloudMessage } from '@/api/endpoints';

/**
 * «موقع مباشر»: the message is made here, then the phone's own service moves it
 * (it goes on with the app closed) with a secret that is good for that message only.
 */
export async function startLive(
  peer: string,
  at: { lat: number; lng: number; acc?: number },
  minutes: number,
): Promise<CloudMessage> {
  const { message, liveToken } = await cloudApi.send(peer, { clientId: randomId(), place: { ...at, minutes } });
  try {
    if (!liveToken || !KayfPlace) throw new Error('NOT_HERE');
    await KayfPlace.startLive(message.id, `${API_URL}/api/live/${message.id}`, liveToken, message.place!.live!.until);
  } catch (e) {
    await cloudApi.stopLive(message.id).catch(() => undefined);
    throw e;
  }
  return message;
}

export async function stopLive(id: string) {
  KayfPlace?.stopLive(id);
  await cloudApi.stopLive(id);
}
