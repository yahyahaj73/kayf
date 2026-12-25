import { File, Paths } from 'expo-file-system';
import { ApiError, getAccessToken } from '@/api/client';
import { chatApi } from '@/api/endpoints';
import { API_URL } from '@/config';

/**
 * Profile photo / cover transfer (Android). Images are fetched with the
 * signed-in token into the cache, one file per (user, kind, version), so a new
 * photo is a new file and an old one is never shown again.
 */
export type PhotoKind = 'avatar' | 'cover';

const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });
const refresh = () => chatApi.keyCount().catch(() => undefined);

export async function uploadPhoto(kind: PhotoKind, uri: string, retried = false): Promise<number> {
  const r = await new File(uri).upload(`${API_URL}/api/profile/photo/${kind}`, {
    httpMethod: 'PUT',
    headers: { ...auth(), 'Content-Type': 'image/jpeg' },
  });
  if (r.status === 401 && !retried) {
    await refresh();
    return uploadPhoto(kind, uri, true);
  }
  if (r.status !== 200) throw new ApiError(r.status, JSON.parse(r.body || '{}')?.error?.code ?? 'UPLOAD_FAILED');
  return (JSON.parse(r.body) as { v: number }).v;
}

export async function loadPhoto(id: string, kind: PhotoKind, v: number, retried = false): Promise<string | null> {
  const dest = new File(Paths.cache, `profile-${id}-${kind}-${v}.jpg`);
  if (dest.exists) return dest.uri;
  try {
    const f = await File.downloadFileAsync(`${API_URL}/api/profile/${id}/photo/${kind}`, dest, { headers: auth() });
    return f.uri;
  } catch (e) {
    if (dest.exists) dest.delete();
    if (/401/.test(String(e)) && !retried) {
      await refresh();
      return loadPhoto(id, kind, v, true);
    }
    return null;
  }
}
