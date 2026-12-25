import { ApiError, getAccessToken } from '@/api/client';
import { chatApi } from '@/api/endpoints';
import { API_URL } from '@/config';

/** Upload / download of encrypted attachment bytes (browser). */
const auth = () => ({ Authorization: `Bearer ${getAccessToken() ?? ''}` });
const refresh = () => chatApi.keyCount().catch(() => undefined);

export async function uploadFile(to: string, cipher: Uint8Array, retried = false): Promise<string> {
  let r: Response;
  try {
    r = await fetch(`${API_URL}/api/chat/files?to=${to}`, {
      method: 'POST',
      headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
      body: cipher as BodyInit,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }
  if (r.status === 401 && !retried) {
    await refresh();
    return uploadFile(to, cipher, true);
  }
  if (r.status !== 201) {
    const body = (await r.json().catch(() => ({}))) as { error?: { code?: string } };
    throw new ApiError(r.status, body.error?.code ?? 'UPLOAD_FAILED');
  }
  return ((await r.json()) as { id: string }).id;
}

export async function downloadFile(fid: string, retried = false): Promise<Uint8Array> {
  let r: Response;
  try {
    r = await fetch(`${API_URL}/api/chat/files/${fid}`, { headers: auth() });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }
  if (r.status === 401 && !retried) {
    await refresh();
    return downloadFile(fid, true);
  }
  if (!r.ok) throw new ApiError(r.status, r.status === 404 ? 'FILE_NOT_FOUND' : 'DOWNLOAD_FAILED');
  return new Uint8Array(await r.arrayBuffer());
}

export async function deleteRemoteFile(fid: string) {
  await fetch(`${API_URL}/api/chat/files/${fid}`, { method: 'DELETE', headers: auth() }).catch(() => undefined);
}

/** Encrypted story bytes (browser). */
export async function uploadStory(
  query: string,
  cipher: Uint8Array,
  retried = false,
): Promise<{ id: string; audience: string[] }> {
  const r = await fetch(`${API_URL}/api/stories?${query}`, {
    method: 'POST',
    headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
    body: cipher as BodyInit,
  }).catch(() => null);
  if (!r) throw new ApiError(0, 'NETWORK_ERROR');
  if (r.status === 401 && !retried) {
    await refresh();
    return uploadStory(query, cipher, true);
  }
  if (r.status !== 201) {
    const b = (await r.json().catch(() => ({}))) as { error?: { code?: string } };
    throw new ApiError(r.status, b.error?.code ?? 'UPLOAD_FAILED');
  }
  return r.json();
}

export async function downloadStory(sid: string, retried = false): Promise<Uint8Array> {
  const r = await fetch(`${API_URL}/api/stories/${sid}/file`, { headers: auth() }).catch(() => null);
  if (!r) throw new ApiError(0, 'NETWORK_ERROR');
  if (r.status === 401 && !retried) {
    await refresh();
    return downloadStory(sid, true);
  }
  if (!r.ok) throw new ApiError(r.status, 'STORY_NOT_FOUND');
  return new Uint8Array(await r.arrayBuffer());
}

export async function uploadBackup(blob: Uint8Array, retried = false): Promise<void> {
  const r = await fetch(`${API_URL}/api/backup`, {
    method: 'PUT',
    headers: { ...auth(), 'Content-Type': 'application/octet-stream' },
    body: blob as BodyInit,
  }).catch(() => null);
  if (!r) throw new ApiError(0, 'NETWORK_ERROR');
  if (r.status === 401 && !retried) {
    await refresh();
    return uploadBackup(blob, true);
  }
  if (r.status === 413) throw new ApiError(413, 'BACKUP_TOO_LARGE');
  if (!r.ok) {
    const b = (await r.json().catch(() => ({}))) as { error?: { code?: string } };
    throw new ApiError(r.status, b.error?.code ?? 'UPLOAD_FAILED');
  }
}

export async function downloadBackup(retried = false): Promise<Uint8Array> {
  const r = await fetch(`${API_URL}/api/backup`, { headers: auth() }).catch(() => null);
  if (!r) throw new ApiError(0, 'NETWORK_ERROR');
  if (r.status === 401 && !retried) {
    await refresh();
    return downloadBackup(true);
  }
  if (!r.ok) throw new ApiError(r.status, r.status === 404 ? 'NO_BACKUP' : 'NETWORK_ERROR');
  return new Uint8Array(await r.arrayBuffer());
}
