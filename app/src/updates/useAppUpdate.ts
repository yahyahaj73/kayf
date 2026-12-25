import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';
import * as Application from 'expo-application';
import { KayfUpdater } from '@modules/kayf-updater';
import { setUpgradeRequiredHandler } from '@/api/client';
import { PublicRelease, updatesApi } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { DEMO } from '@/config';
import {
  apkLink,
  cleanOldDownloads,
  discardDownload,
  hasDownloadFor,
  pollDownload,
  Progress,
  startDownload,
} from './downloader';
import { isValidUpdateSignature } from './signature';

export type UpdatePhase =
  | 'idle' // no update / not checked
  | 'available' // update offered
  | 'downloading' // in Android's DownloadManager: continues when the app is closed
  | 'paused' // Android is waiting (no connection…): resumes by itself
  | 'verifying' // SHA-256 + Ed25519
  | 'needPermission' // user must allow installs from this app
  | 'readyToInstall' // installer opened (can be reopened)
  | 'failed'; // verification or install failed → offer the browser link

export interface UpdateState {
  phase: UpdatePhase;
  release: PublicRelease | null;
  mandatory: boolean;
  testing: boolean;
  progress: Progress | null;
  error: string | null;
  dismissed: boolean;
}

const enabled = !!KayfUpdater && !DEMO;
const POLL_MS = 1_000;
const PACKAGE = Application.applicationId ?? '';

export const installedVersionCode = () => Number(Application.nativeBuildVersion ?? 0) || 0;
export const installedVersionName = () => Application.nativeApplicationVersion ?? '';

const errorText = {
  DOWNLOAD: 'تعذّر تنزيل التحديث.',
  SHA256: 'الملف وصل ناقص أو متغيّر، فحذفناه.',
  SIGNATURE: 'توقيع التحديث غير صحيح، فحذفناه لحمايتك.',
  WRONG_PACKAGE: 'الملف ليس تحديثاً لهذا التطبيق، فحذفناه.',
  NOT_NEWER: 'هذه النسخة ليست أحدث من المثبّتة.',
  INSTALL: 'تعذّر فتح شاشة التثبيت.',
};

export function useAppUpdate() {
  const { state: auth } = useAuth();
  const [state, setState] = useState<UpdateState>({
    phase: 'idle',
    release: null,
    mandatory: false,
    testing: false,
    progress: null,
    error: null,
    dismissed: false,
  });
  const busy = useRef(false);
  const verified = useRef<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const set = (patch: Partial<UpdateState>) => setState((s) => ({ ...s, ...patch }));

  const check = useCallback(async () => {
    if (!enabled || busy.current) return;
    try {
      const res = await updatesApi.latest(installedVersionCode());
      if (!res.updateAvailable) {
        await cleanOldDownloads();
        set({ phase: 'idle', release: null, mandatory: false, testing: false, dismissed: false });
        return;
      }
      setState((s) => ({
        ...s,
        release: res.release,
        // Decided by the server: never forced for the owner.
        mandatory: res.mandatory,
        testing: res.testing,
        // A different release resets progress; the same one keeps its phase.
        phase: s.release?.id === res.release.id && s.phase !== 'idle' ? s.phase : 'available',
        dismissed: false, // optional updates are suggested again on every open
      }));
      // A download started earlier (maybe finished while the app was closed): pick it up.
      if (stateRef.current.phase !== 'downloading' && (await hasDownloadFor(res.release))) {
        set({ phase: 'downloading', error: null });
      }
    } catch {
      /* offline or server asleep: try again next time the app opens */
    }
  }, []);

  const fail = async (error: string) => {
    await discardDownload();
    set({ phase: 'failed', error, progress: null });
  };

  /** Ask for "install unknown apps" if needed, then open the system installer. */
  const install = useCallback(async (fileUri: string) => {
    if (!KayfUpdater) return;
    if (!KayfUpdater.canRequestPackageInstalls()) {
      set({ phase: 'needPermission' });
      return;
    }
    try {
      await KayfUpdater.installApk(fileUri);
      set({ phase: 'readyToInstall', error: null });
    } catch (e) {
      const code = (e as { code?: string }).code;
      set({
        phase: 'failed',
        error:
          code === 'WRONG_PACKAGE'
            ? errorText.WRONG_PACKAGE
            : code === 'NOT_NEWER'
              ? errorText.NOT_NEWER
              : errorText.INSTALL,
      });
    }
  }, []);

  /** Verify the finished file, then open the installer. */
  const verifyAndInstall = useCallback(
    async (release: PublicRelease, fileUri: string) => {
      if (!KayfUpdater) return;
      set({ phase: 'verifying', error: null });
      try {
        // 1) The file is exactly the one CI built.
        const sha = await KayfUpdater.sha256File(fileUri);
        if (sha !== release.sha256) return await fail(errorText.SHA256);
        // 2) CI really signed this package, version, size and SHA-256 (Ed25519).
        if (!isValidUpdateSignature(release.signature, PACKAGE, release.versionCode, release.sizeBytes, sha)) {
          return await fail(errorText.SIGNATURE);
        }
        // 3) It is this app, and newer. Android itself enforces the same signing key.
        const apk = await KayfUpdater.inspectApk(fileUri);
        if (!apk.samePackage) return await fail(errorText.WRONG_PACKAGE);
        if (!apk.isNewer) return await fail(errorText.NOT_NEWER);
        verified.current = fileUri;
        await install(fileUri);
      } catch {
        await fail(errorText.DOWNLOAD);
      }
    },
    [install],
  );

  /** One look at the background download. */
  const poll = useCallback(async () => {
    const release = stateRef.current.release;
    if (!release || busy.current) return;
    busy.current = true;
    try {
      const r = await pollDownload(release);
      if (r.state === 'running') set({ phase: 'downloading', progress: r.progress, error: null });
      else if (r.state === 'waiting')
        set({ phase: 'paused', progress: r.progress, error: 'بانتظار الاتصال… سيكمل التنزيل تلقائياً.' });
      else if (r.state === 'done') await verifyAndInstall(release, r.fileUri);
      else if (r.state === 'failed') set({ phase: 'failed', error: errorText.DOWNLOAD, progress: null });
      else set({ phase: 'available', progress: null });
    } catch {
      /* try again on the next tick */
    } finally {
      busy.current = false;
    }
  }, [verifyAndInstall]);

  const start = useCallback(async () => {
    const release = stateRef.current.release;
    if (!KayfUpdater || !release) return;
    // Already verified (e.g. back from the permission screen): go straight to the installer.
    if (
      verified.current &&
      (stateRef.current.phase === 'needPermission' || stateRef.current.phase === 'readyToInstall')
    ) {
      return install(verified.current);
    }
    try {
      await startDownload(release);
      set({ phase: 'downloading', error: null, progress: { written: 0, total: release.sizeBytes } });
    } catch {
      set({ phase: 'failed', error: errorText.DOWNLOAD });
    }
  }, [install]);

  const later = useCallback(() => {
    if (stateRef.current.mandatory) return;
    set({ dismissed: true }); // the download (if any) keeps going in the background
  }, []);

  /** Fallback that never locks anyone in: download the APK in the browser. */
  const openLink = useCallback(() => {
    const r = stateRef.current.release;
    if (r) void Linking.openURL(apkLink(r));
  }, []);

  const openPermissionSettings = useCallback(() => KayfUpdater?.openInstallPermissionSettings(), []);

  // Check on launch, when the app comes back from the background,
  // and when the server refuses this version (426).
  useEffect(() => {
    void check();
    setUpgradeRequiredHandler(() => void check());
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      const { phase } = stateRef.current;
      if (phase === 'needPermission')
        void start(); // back from Settings → installer
      else if (phase === 'downloading' || phase === 'paused') void poll();
      else if (phase !== 'verifying' && phase !== 'readyToInstall') void check();
    });
    return () => sub.remove();
  }, [check, start, poll]);

  // Signing in changes the answer (the owner gets test builds and is never forced).
  // Each signed-in phone reports its version; the owner's confirms a tested build.
  const signedInAs = auth.status === 'signedIn' ? auth.user.id : null;
  useEffect(() => {
    if (!enabled || !signedInAs) return;
    void check();
    updatesApi.reportInstalled(installedVersionCode()).catch(() => undefined);
  }, [signedInAs, check]);

  // Follow the background download while the app is open.
  useEffect(() => {
    if (state.phase !== 'downloading' && state.phase !== 'paused') return;
    void poll();
    const t = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(t);
  }, [state.phase, poll]);

  return { state, enabled, start, later, openLink, openPermissionSettings, retry: start };
}
