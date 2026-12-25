import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export interface ApkInspection {
  packageName: string;
  versionCode: number;
  installedVersionCode: number;
  samePackage: boolean;
  isNewer: boolean;
}

export interface DownloadStatus {
  status: 'pending' | 'running' | 'paused' | 'successful' | 'failed' | 'missing';
  downloaded?: number;
  total?: number;
  reason?: number;
}

interface KayfUpdaterNative {
  startDownload(url: string, authorization: string | null, fileName: string, title: string): number;
  downloadStatus(id: number): DownloadStatus;
  cancelDownload(id: number): boolean;
  adoptDownload(id: number, fileName: string): Promise<string>;
  clearUpdateFiles(keep: string | null): Promise<boolean>;
  sha256File(fileUri: string): Promise<string>;
  inspectApk(fileUri: string): Promise<ApkInspection>;
  canRequestPackageInstalls(): boolean;
  openInstallPermissionSettings(): void;
  installApk(fileUri: string): Promise<boolean>;
}

/** Native updater; null on iOS and web (they update by other means). */
export const KayfUpdater: KayfUpdaterNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<KayfUpdaterNative>('KayfUpdater') : null;
