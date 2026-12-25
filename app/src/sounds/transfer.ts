import { File, Paths } from 'expo-file-system';
import { ApiError, getAccessToken } from '@/api/client';
import { chatApi, LibrarySound } from '@/api/endpoints';
import { API_URL } from '@/config';

/** «مكتبة الأصوات» files on the phone: fetched signed in, kept in the cache. */
const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });
const refresh = () => chatApi.keyCount().catch(() => undefined);

export async function librarySoundUri(id: string, retried = false): Promise<string> {
  const dest = new File(Paths.cache, `sound-${id}.m4a`);
  if (dest.exists) return dest.uri;
  try {
    return (await File.downloadFileAsync(`${API_URL}/api/sounds/${id}/file`, dest, { headers: auth() })).uri;
  } catch (e) {
    if (dest.exists) dest.delete();
    if (/401/.test(String(e)) && !retried) {
      await refresh();
      return librarySoundUri(id, true);
    }
    throw e;
  }
}

export async function uploadLibrarySound(
  uri: string,
  mime: string,
  title: string,
  seconds: number,
  retried = false,
): Promise<LibrarySound> {
  const q = `title=${encodeURIComponent(title)}&seconds=${seconds.toFixed(2)}`;
  const r = await new File(uri).upload(`${API_URL}/api/sounds?${q}`, {
    httpMethod: 'POST',
    headers: { ...auth(), 'Content-Type': mime },
  });
  if (r.status === 401 && !retried) {
    await refresh();
    return uploadLibrarySound(uri, mime, title, seconds, true);
  }
  if (r.status !== 201) throw new ApiError(r.status, JSON.parse(r.body || '{}')?.error?.code ?? 'UPLOAD_FAILED');
  return (JSON.parse(r.body) as { sound: LibrarySound }).sound;
}

/** Copies a sound out of the cache so it stays on this phone. */
export async function keepSound(uri: string, key: string): Promise<string> {
  const dest = new File(Paths.document, `my-sound-${key}.m4a`);
  await new File(uri).copy(dest);
  return dest.uri;
}

export function dropFile(uri: string) {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    /* already gone */
  }
}
