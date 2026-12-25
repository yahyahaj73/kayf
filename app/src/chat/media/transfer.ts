import { File, Paths } from 'expo-file-system';
import { ApiError, getAccessToken } from '@/api/client';
import { chatApi } from '@/api/endpoints';
import { API_URL } from '@/config';
import { randomId } from '@/crypto/random';

/**
 * Upload / download of encrypted attachment bytes (Android: native transfer,
 * so 25 MB never has to pass through JavaScript strings).
 */
const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });

/** An expired access token: any API call refreshes it. */
const refresh = () => chatApi.keyCount().catch(() => undefined);

export async function uploadFile(to: string, cipher: Uint8Array, retried = false): Promise<string> {
  const tmp = new File(Paths.cache, `up-${randomId(8)}.bin`);
  tmp.create();
  await tmp.write(cipher);
  try {
    const r = await tmp.upload(`${API_URL}/api/chat/files?to=${to}`, {
      httpMethod: 'POST',
      headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
    });
    if (r.status === 401 && !retried) {
      await refresh();
      return uploadFile(to, cipher, true);
    }
    if (r.status !== 201) throw new ApiError(r.status, JSON.parse(r.body || '{}')?.error?.code ?? 'UPLOAD_FAILED');
    return (JSON.parse(r.body) as { id: string }).id;
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

export async function downloadFile(fid: string, retried = false): Promise<Uint8Array> {
  const tmp = new File(Paths.cache, `down-${randomId(8)}.bin`);
  try {
    const f = await File.downloadFileAsync(`${API_URL}/api/chat/files/${fid}`, tmp, {
      headers: auth(),
      idempotent: true,
    });
    return await f.bytes();
  } catch (e) {
    const msg = String(e);
    if (/401/.test(msg) && !retried) {
      await refresh();
      return downloadFile(fid, true);
    }
    if (/404/.test(msg)) throw new ApiError(404, 'FILE_NOT_FOUND');
    throw new ApiError(0, 'NETWORK_ERROR');
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

/** Saved on this phone: the server copy can go. */
export async function deleteRemoteFile(fid: string) {
  await fetch(`${API_URL}/api/chat/files/${fid}`, { method: 'DELETE', headers: auth() }).catch(() => undefined);
}

/** Encrypted story bytes (same transport as attachments). Returns the server's JSON. */
export async function uploadStory(
  query: string,
  cipher: Uint8Array,
  retried = false,
): Promise<{ id: string; audience: string[] }> {
  const tmp = new File(Paths.cache, `story-${randomId(8)}.bin`);
  tmp.create();
  await tmp.write(cipher);
  try {
    const r = await tmp.upload(`${API_URL}/api/stories?${query}`, {
      httpMethod: 'POST',
      headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
    });
    if (r.status === 401 && !retried) {
      await refresh();
      return uploadStory(query, cipher, true);
    }
    if (r.status !== 201) throw new ApiError(r.status, JSON.parse(r.body || '{}')?.error?.code ?? 'UPLOAD_FAILED');
    return JSON.parse(r.body);
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

export async function downloadStory(sid: string, retried = false): Promise<Uint8Array> {
  const tmp = new File(Paths.cache, `story-${randomId(8)}.bin`);
  try {
    const f = await File.downloadFileAsync(`${API_URL}/api/stories/${sid}/file`, tmp, {
      headers: auth(),
      idempotent: true,
    });
    return await f.bytes();
  } catch (e) {
    if (/401/.test(String(e)) && !retried) {
      await refresh();
      return downloadStory(sid, true);
    }
    throw new ApiError(/404/.test(String(e)) ? 404 : 0, /404/.test(String(e)) ? 'STORY_NOT_FOUND' : 'NETWORK_ERROR');
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

/** The encrypted backup (native transfer: a big file never passes through JS strings). */
export async function uploadBackup(blob: Uint8Array, retried = false): Promise<void> {
  const tmp = new File(Paths.cache, `backup-${randomId(8)}.bin`);
  tmp.create();
  await tmp.write(blob);
  try {
    const r = await tmp.upload(`${API_URL}/api/backup`, {
      httpMethod: 'PUT',
      headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
    });
    if (r.status === 401 && !retried) {
      await refresh();
      return uploadBackup(blob, true);
    }
    if (r.status === 413) throw new ApiError(413, 'BACKUP_TOO_LARGE');
    if (r.status !== 200) throw new ApiError(r.status, JSON.parse(r.body || '{}')?.error?.code ?? 'UPLOAD_FAILED');
  } finally {
    if (tmp.exists) tmp.delete();
  }
}

export async function downloadBackup(retried = false): Promise<Uint8Array> {
  const tmp = new File(Paths.cache, `backup-${randomId(8)}.bin`);
  try {
    const f = await File.downloadFileAsync(`${API_URL}/api/backup`, tmp, { headers: auth(), idempotent: true });
    return await f.bytes();
  } catch (e) {
    if (/401/.test(String(e)) && !retried) {
      await refresh();
      return downloadBackup(true);
    }
    throw new ApiError(/404/.test(String(e)) ? 404 : 0, /404/.test(String(e)) ? 'NO_BACKUP' : 'NETWORK_ERROR');
  } finally {
    if (tmp.exists) tmp.delete();
  }
}
