import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export interface ComposeOptions {
  base: string;
  image: boolean;
  /** A photo with a sound becomes a video this long. */
  imageMs?: number;
  /** Key from holdOverlay. */
  overlay?: string;
  /** Width / height of what the person sees. Missing: the whole picture. */
  aspect?: number;
  speed?: number;
  sound?: string;
  soundStartMs?: number;
  keepAudio?: boolean;
  /** Digital zoom while filming: ms, factor, ms, factor… */
  zoom?: number[];
}

interface KayfMediaNative {
  /** Joins recordings and keeps start..end (ms; end 0 = to the end), without re-encoding. */
  cutAudio(inputs: string[], startMs: number, endMs: number): Promise<{ uri: string; durationMs: number }>;
  /** Keeps what the view with this nativeID shows now (the last 3 are kept). */
  holdOverlay(nativeId: string): Promise<string>;
  bakePhoto(
    uri: string,
    overlay: string | null,
    aspect: number,
    maxSide: number,
  ): Promise<{ uri: string; width: number; height: number }>;
  /** Digital zoom past the camera's own: the middle of the photo. */
  zoomPhoto(uri: string, factor: number): Promise<{ uri: string; width: number; height: number }>;
  /** `points`: x, y, x, y… as 0..1 of the seen picture. */
  cutSticker(uri: string, points: number[], aspect: number): Promise<{ uri: string; width: number; height: number }>;
  compose(o: ComposeOptions): Promise<{ uri: string; size: number; durationMs: number; width: number; height: number }>;
  /** What a video really is. */
  videoInfo?(uri: string): Promise<{ width: number; height: number; codec: string; fps: number; mbps: number }>;
  /** Android 10+ (no permission needed there). */
  hasAlbum?(): boolean;
  /** A copy in the phone's gallery, album «Kayf». */
  saveToAlbum?(uri: string, mime: string, takenAt: number): Promise<boolean>;
  clipAudio(uri: string, startMs: number, lengthMs: number): Promise<{ uri: string; durationMs: number }>;
}

/** On-device media tools (Android). Null elsewhere. */
export const KayfMedia: KayfMediaNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<KayfMediaNative>('KayfMedia') : null;
