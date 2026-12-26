import { ApiError, api, getAccessToken } from '@/api/client';
import { API_URL } from '@/config';
import { inParallel } from './pieces';
import { readMedia, saveMedia } from './storage';

/** Cloud media (browser): 2 MB pieces, resumable. */
const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });
const refresh = () => api('/api/c/chats').catch(() => undefined);

export async function uploadCloud(bytes: Uint8Array, mime: string, onProgress?: (p: number) => void): Promise<string> {
  const start = await api<{ id: string; chunkSize: number; chunks: number }>('/api/files', {
    method: 'POST',
    body: { size: bytes.length, mime },
  });
  let sent = 0;
  await inParallel(start.chunks, async (idx) => {
    const piece = bytes.slice(idx * start.chunkSize, (idx + 1) * start.chunkSize);
    for (let tries = 0; ; tries += 1) {
      let r: Response | null = null;
      try {
        r = await fetch(`${API_URL}/api/files/${start.id}/chunks/${idx}`, {
          method: 'PUT',
          headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
          body: piece as BodyInit,
        });
      } catch {
        r = null;
      }
      if (r?.ok) break;
      if (r?.status === 401 && tries < 1) await refresh();
      else if (r && r.status >= 400 && r.status < 500) throw new ApiError(r.status, 'UPLOAD_FAILED');
      else if (tries >= 3) throw new ApiError(0, 'NETWORK_ERROR');
      else await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1)));
    }
    onProgress?.((sent += 1) / start.chunks);
  });
  await api(`/api/files/${start.id}/complete`, { method: 'POST' });
  return start.id;
}

async function downloadCloud(fid: string, retried = false): Promise<Uint8Array> {
  let r: Response;
  try {
    r = await fetch(`${API_URL}/api/files/${fid}`, { headers: auth() });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }
  if (r.status === 401 && !retried) {
    await refresh();
    return downloadCloud(fid, true);
  }
  if (r.status === 404) throw new ApiError(404, 'FILE_NOT_FOUND');
  if (!r.ok) throw new ApiError(r.status, 'DOWNLOAD_FAILED');
  return new Uint8Array(await r.arrayBuffer());
}

/** Browsers: the media folder is encrypted IndexedDB, read it then upload. */
export async function uploadCloudLocal(local: string, mime: string, onProgress?: (p: number) => void) {
  return uploadCloud(await readMedia(local), mime, onProgress);
}

export async function downloadCloudTo(userId: string, id: string, fid: string, mime?: string): Promise<string> {
  return saveMedia(userId, id, await downloadCloud(fid), mime);
}
