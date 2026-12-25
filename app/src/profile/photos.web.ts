import { ApiError, getAccessToken } from '@/api/client';
import { chatApi } from '@/api/endpoints';
import { API_URL } from '@/config';

/** Profile photo / cover transfer (browser): blob URLs, kept for the session. */
export type PhotoKind = 'avatar' | 'cover';

const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });
const refresh = () => chatApi.keyCount().catch(() => undefined);
const urls = new Map<string, string>();

export async function uploadPhoto(kind: PhotoKind, uri: string, retried = false): Promise<number> {
  const body = await (await fetch(uri)).blob();
  const r = await fetch(`${API_URL}/api/profile/photo/${kind}`, {
    method: 'PUT',
    headers: { ...auth(), 'Content-Type': 'image/jpeg' },
    body,
  });
  if (r.status === 401 && !retried) {
    await refresh();
    return uploadPhoto(kind, uri, true);
  }
  if (r.status !== 200) {
    const b = (await r.json().catch(() => ({}))) as { error?: { code?: string } };
    throw new ApiError(r.status, b.error?.code ?? 'UPLOAD_FAILED');
  }
  return ((await r.json()) as { v: number }).v;
}

export async function loadPhoto(id: string, kind: PhotoKind, v: number, retried = false): Promise<string | null> {
  const key = `${id}-${kind}-${v}`;
  const known = urls.get(key);
  if (known) return known;
  const r = await fetch(`${API_URL}/api/profile/${id}/photo/${kind}`, { headers: auth() }).catch(() => null);
  if (r?.status === 401 && !retried) {
    await refresh();
    return loadPhoto(id, kind, v, true);
  }
  if (!r?.ok) return null;
  const url = URL.createObjectURL(await r.blob());
  urls.set(key, url);
  return url;
}
