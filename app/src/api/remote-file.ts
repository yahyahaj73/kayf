import { File, Paths } from 'expo-file-system';
import { getAccessToken, refreshSession } from '@/api/client';
import { API_URL } from '@/config';

const running = new Map<string, Promise<string | null>>();

/**
 * A small file of the server (map picture, sticker) in the phone's cache, fetched
 * signed in. `name` says which one it is: the same name is never fetched twice.
 */
export function remoteFile(path: string, name: string): Promise<string | null> {
  const busy = running.get(name);
  if (busy) return busy;
  const run = load(path, name).finally(() => running.delete(name));
  running.set(name, run);
  return run;
}

async function load(path: string, name: string, retried = false): Promise<string | null> {
  const dest = new File(Paths.cache, `kayf-${name}`);
  if (dest.exists) return dest.uri;
  const part = new File(Paths.cache, `kayf-part-${name}`);
  try {
    if (part.exists) part.delete();
    const f = await File.downloadFileAsync(`${API_URL}${path}`, part, {
      headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` },
    });
    // Whole or not at all.
    await f.move(dest);
    return dest.uri;
  } catch (e) {
    if (part.exists) part.delete();
    if (/401/.test(String(e)) && !retried) {
      await refreshSession().catch(() => null);
      return load(path, name, true);
    }
    return dest.exists ? dest.uri : null;
  }
}

/** Only in the browser: the app installs updates by itself. */
export async function saveRemote(_path: string, _fileName: string): Promise<boolean> {
  return false;
}

/** An animation's JSON. */
export async function remoteText(path: string, name: string): Promise<string | null> {
  const uri = await remoteFile(path, name);
  return uri ? new File(uri).text() : null;
}
