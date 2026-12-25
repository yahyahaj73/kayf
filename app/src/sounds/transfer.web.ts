import { ApiError, getAccessToken } from '@/api/client';
import { LibrarySound } from '@/api/endpoints';
import { API_URL } from '@/config';

const cache = new Map<string, string>();
const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });

export async function librarySoundUri(id: string): Promise<string> {
  const have = cache.get(id);
  if (have) return have;
  const r = await fetch(`${API_URL}/api/sounds/${id}/file`, { headers: auth() });
  if (!r.ok) throw new ApiError(r.status, 'DOWNLOAD_FAILED');
  const url = URL.createObjectURL(await r.blob());
  cache.set(id, url);
  return url;
}

export async function uploadLibrarySound(uri: string, mime: string, title: string, seconds: number) {
  const q = `title=${encodeURIComponent(title)}&seconds=${seconds.toFixed(2)}`;
  const r = await fetch(`${API_URL}/api/sounds?${q}`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': mime },
    body: await (await fetch(uri)).blob(),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(r.status, j?.error?.code ?? 'UPLOAD_FAILED');
  return (j as { sound: LibrarySound }).sound;
}

export const keepSound = async (uri: string, _key: string) => uri;
export const dropFile = (_uri: string) => undefined;
