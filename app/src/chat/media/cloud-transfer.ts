import { File, Paths } from 'expo-file-system';
import { ApiError, api, getAccessToken } from '@/api/client';
import { API_URL } from '@/config';
import { randomId } from '@/crypto/random';
import { inParallel } from './pieces';
import { saveMediaFile } from './storage';

/**
 * Cloud media (phones): uploaded in 2 MB pieces with the native uploader, so a
 * long video never passes through JavaScript in one go; resumes after a drop.
 */
const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });
/** Any API call refreshes an expired access token. */
const refresh = () => api('/api/c/chats').catch(() => undefined);

export async function uploadCloud(bytes: Uint8Array, mime: string, onProgress?: (p: number) => void): Promise<string> {
  const start = await api<{ id: string; chunkSize: number; chunks: number }>('/api/files', {
    method: 'POST',
    body: { size: bytes.length, mime },
  });
  let sent = 0;
  await inParallel(start.chunks, async (idx) => {
    await putPiece(start.id, idx, bytes.subarray(idx * start.chunkSize, (idx + 1) * start.chunkSize));
    onProgress?.((sent += 1) / start.chunks);
  });
  await api(`/api/files/${start.id}/complete`, { method: 'POST' });
  return start.id;
}

async function putPiece(fid: string, idx: number, piece: Uint8Array, tries = 0): Promise<void> {
  const tmp = new File(Paths.cache, `piece-${randomId(8)}.bin`);
  tmp.create();
  await tmp.write(piece);
  try {
    const r = await tmp.upload(`${API_URL}/api/files/${fid}/chunks/${idx}`, {
      httpMethod: 'PUT',
      headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
    });
    if (r.status === 401 && tries < 1) {
      await refresh();
      return putPiece(fid, idx, piece, tries + 1);
    }
    if (r.status !== 200) throw new ApiError(r.status, 'UPLOAD_FAILED');
  } catch (e) {
    // A dropped connection: try this piece again (the others are kept).
    if (tries < 3 && !(e instanceof ApiError && e.status >= 400 && e.status < 500)) {
      await new Promise((ok) => setTimeout(ok, 1500 * (tries + 1)));
      return putPiece(fid, idx, piece, tries + 1);
    }
    throw e instanceof ApiError ? e : new ApiError(0, 'NETWORK_ERROR');
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

/** Downloads a cloud file straight into the media folder (never all in memory). */
export async function downloadCloudTo(
  userId: string,
  id: string,
  fid: string,
  mime?: string,
  retried = false,
): Promise<string> {
  const tmp = new File(Paths.cache, `down-${randomId(8)}.bin`);
  try {
    const f = await File.downloadFileAsync(`${API_URL}/api/files/${fid}`, tmp, { headers: auth(), idempotent: true });
    return await saveMediaFile(userId, id, f.uri, mime);
  } catch (e) {
    const msg = String(e);
    if (/401/.test(msg) && !retried) {
      await refresh();
      return downloadCloudTo(userId, id, fid, mime, true);
    }
    if (/404/.test(msg)) throw new ApiError(404, 'FILE_NOT_FOUND');
    throw new ApiError(0, 'NETWORK_ERROR');
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

/** Uploads a file of the media folder piece by piece (never all in memory). */
export async function uploadCloudLocal(local: string, mime: string, onProgress?: (p: number) => void): Promise<string> {
  const src = new File(local);
  const size = src.size ?? 0;
  const start = await api<{ id: string; chunkSize: number; chunks: number }>('/api/files', {
    method: 'POST',
    body: { size, mime },
  });
  // Resume: pieces already on the server are skipped.
  const { have } = await api<{ have: number[] }>(`/api/files/${start.id}/chunks`);
  const done = new Set(have);
  const handle = src.open();
  try {
    let sent = done.size;
    // One reader: the handle has a single position.
    let reading: Promise<unknown> = Promise.resolve();
    const read = (idx: number) => {
      const r = reading.then(() => {
        handle.offset = idx * start.chunkSize;
        return handle.readBytes(start.chunkSize);
      });
      reading = r.catch(() => undefined);
      return r;
    };
    await inParallel(start.chunks, async (idx) => {
      if (done.has(idx)) return;
      await putPiece(start.id, idx, await read(idx));
      onProgress?.((sent += 1) / start.chunks);
    });
  } finally {
    handle.close();
  }
  await api(`/api/files/${start.id}/complete`, { method: 'POST' });
  return start.id;
}
