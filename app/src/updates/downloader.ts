import AsyncStorage from '@react-native-async-storage/async-storage';
import { KayfUpdater } from '@modules/kayf-updater';
import { API_URL } from '@/config';
import { getAccessToken } from '@/api/client';
import { PublicRelease, updatesApi } from '@/api/endpoints';

/**
 * Background update downloads.
 *
 * The APK is downloaded by Android's system DownloadManager: it keeps going
 * when the app is closed, shows the system download notification and resumes
 * by itself after a lost connection. We remember which download belongs to
 * which release, so when the app is opened again we pick up where it is.
 *
 * When it finishes, the file is copied into the app's private cache and only
 * that private copy is verified (SHA-256 + Ed25519) and installed.
 */
const KEY = 'kayf.update.download';

interface Saved {
  releaseId: string;
  downloadId: number;
}

export interface Progress {
  written: number;
  total: number;
}

export type DownloadPoll =
  | { state: 'none' } // nothing started for this release
  | { state: 'running'; progress: Progress }
  | { state: 'waiting'; progress: Progress } // paused by Android: no network, etc.
  | { state: 'done'; fileUri: string }
  | { state: 'failed' };

export const apkFileName = (r: PublicRelease) => `kayf-${r.versionCode}-${r.sha256.slice(0, 12)}.apk`;

/** Public link to the APK, for downloading in the browser if anything fails in the app. */
export const apkLink = (r: PublicRelease) => `${API_URL}${updatesApi.apkPath(r.id)}`;

async function load(): Promise<Saved | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

const save = (s: Saved | null) => (s ? AsyncStorage.setItem(KEY, JSON.stringify(s)) : AsyncStorage.removeItem(KEY));

/** Starts the background download (or keeps the one already running for this release). */
export async function startDownload(release: PublicRelease): Promise<void> {
  if (!KayfUpdater) throw new Error('NO_UPDATER');
  const saved = await load();
  if (saved?.releaseId === release.id) {
    const s = KayfUpdater.downloadStatus(saved.downloadId).status;
    if (s === 'pending' || s === 'running' || s === 'paused' || s === 'successful') return;
  }
  if (saved) KayfUpdater.cancelDownload(saved.downloadId);
  await KayfUpdater.clearUpdateFiles(null);

  const token = getAccessToken(); // owner-only test builds need the owner's session
  const downloadId = KayfUpdater.startDownload(
    apkLink(release),
    token ? `Bearer ${token}` : null,
    apkFileName(release),
    `تحديث كيف ${release.versionName}`,
  );
  await save({ releaseId: release.id, downloadId });
}

/** Where is the download for this release? Finished downloads are moved to private storage. */
export async function pollDownload(release: PublicRelease): Promise<DownloadPoll> {
  if (!KayfUpdater) return { state: 'none' };
  const saved = await load();
  if (!saved || saved.releaseId !== release.id) return { state: 'none' };

  const st = KayfUpdater.downloadStatus(saved.downloadId);
  const progress = { written: st.downloaded ?? 0, total: st.total && st.total > 0 ? st.total : release.sizeBytes };
  switch (st.status) {
    case 'pending':
    case 'running':
      return { state: 'running', progress };
    case 'paused':
      return { state: 'waiting', progress };
    case 'successful': {
      const fileUri = await KayfUpdater.adoptDownload(saved.downloadId, apkFileName(release));
      await save(null);
      return { state: 'done', fileUri };
    }
    case 'missing':
      // Already adopted earlier (app closed right after), or the user removed it.
      await save(null);
      return { state: 'none' };
    default:
      KayfUpdater.cancelDownload(saved.downloadId);
      await save(null);
      return { state: 'failed' };
  }
}

/** Is there a download (running or finished) for this release? */
export async function hasDownloadFor(release: PublicRelease) {
  const saved = await load();
  return saved?.releaseId === release.id;
}

/** Stop and forget any update download; delete all update files except `keepFileUri`. */
export async function cleanOldDownloads(keepFileUri?: string) {
  if (!KayfUpdater) return;
  const saved = await load();
  if (saved && !keepFileUri) {
    KayfUpdater.cancelDownload(saved.downloadId);
    await save(null);
  }
  await KayfUpdater.clearUpdateFiles(keepFileUri ? (keepFileUri.split('/').pop() ?? null) : null);
}

/** Throw away a bad file so the next attempt starts clean. */
export async function discardDownload() {
  await cleanOldDownloads();
}
