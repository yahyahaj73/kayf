import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { EventSubscription } from 'expo';

/** What this phone's front / back camera can do. */
export interface CameraInfo {
  /** Below 1 = an ultra-wide lens. */
  minZoom: number;
  /** As far as the phone lets apps zoom. */
  maxZoom: number;
  /** As far as the phone's own camera zooms, when known to be more. */
  phoneZoom: number;
  evMin: number;
  evMax: number;
  stabilizers: ('normal' | 'strong')[];
  model: string;
  lenses: string;
  /** What the phone lets apps film, strongest first. */
  videoModes?: VideoMode[];
  /** 8K video offered to apps (only told to the owner). */
  eightK?: boolean;
  /** H.265 made by the phone's own chip. */
  hevc?: boolean;
}

export type VideoMode = '4k60' | '4k' | 'hd60' | 'hd';

interface KayfScreenNative {
  start(): void;
  stop(): void;
  /** The app switcher shows a blank card instead of the last screen (Android 13+). */
  hideInRecents?(): void;
  supported(): { screenshot: boolean; recording: boolean };
  /** Brightness of our window only: 0..1, or -1 to give it back to the phone. */
  setBrightness(value: number): void;
  cameraInfo?(front: boolean): CameraInfo;
  /** What the open camera really does: "stab=2 ois=1 fps=60 plain=0" (video only). */
  cameraState?(): Promise<string>;
  /** The rest acts on the camera that is open; nothing happens without one. */
  setZoom(front: boolean, ratio: number): void;
  setExposure(front: boolean, ev: number): void;
  /** Focuses on a point of the preview (dp) and says how it went. The light isn't touched. */
  focusOn?(front: boolean, x: number, y: number): Promise<'sharp' | 'soft' | 'fixed'>;
  /** Focus by itself again (the light stays as it is). */
  freeFocus?(front: boolean): void;
  lockExposure(front: boolean, on: boolean): void;
  autoExposure(front: boolean): void;
  stabilize(front: boolean, mode: 'off' | 'normal' | 'strong'): void;
  /** Sends `onCameraMoved` once when the phone is turned to something else. */
  watchMotion(on: boolean): void;
  /**
   * The camera preview as a JPEG in the cache (null when there is none). `flip`:
   * undo the selfie mirror; `closer`: digital zoom on top of the camera's.
   */
  snapshot(flip: boolean, closer: number): Promise<{ uri: string; width: number; height: number } | null>;
  addListener(event: 'onCameraMoved', cb: () => void): EventSubscription;
  addListener(event: 'onScreenshot', cb: () => void): EventSubscription;
  addListener(event: 'onRecording', cb: (e: { recording: boolean }) => void): EventSubscription;
}

/** Android's screenshot (14+) and screen-recording (15+) signals. Null elsewhere. */
export const KayfScreen: KayfScreenNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<KayfScreenNative>('KayfScreen') : null;
