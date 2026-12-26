import { getAccessToken, refreshSession } from '@/api/client';
import { API_URL } from '@/config';

const urls = new Map<string, Promise<string | null>>();

async function get(path: string, retried = false): Promise<Response | null> {
  try {
    const r = await fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } });
    if (r.status === 401 && !retried) {
      await refreshSession();
      return get(path, true);
    }
    return r.ok ? r : null;
  } catch {
    return null;
  }
}

/** A small file of the server (map picture, sticker) as a blob URL, kept for the session. */
export function remoteFile(path: string, name: string): Promise<string | null> {
  let p = urls.get(name);
  if (!p) {
    p = get(path).then(async (r) => (r ? URL.createObjectURL(await r.blob()) : null));
    urls.set(name, p);
    void p.then((u) => u ?? urls.delete(name));
  }
  return p;
}

/** Saves a file of the server to the phone's downloads, fetched signed in. */
export async function saveRemote(path: string, fileName: string): Promise<boolean> {
  const r = await get(path);
  if (!r) return false;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

/** An animation's JSON. */
export async function remoteText(path: string, _name: string): Promise<string | null> {
  const r = await get(path);
  return r ? r.text() : null;
}
