import type { VideoMode } from '@modules/kayf-screen';

/** The camera's switches, the same on every camera screen while the app is open. */
export type Stabilizer = 'off' | 'normal' | 'strong';

export interface CameraPrefs {
  /** Seconds before the shot (0 = at once). */
  countdown: 0 | 3 | 5 | 10;
  grid: boolean;
  stabilizer: Stabilizer;
  /** Chosen video quality; null = the strongest this phone has. */
  video: VideoMode | null;
}

let prefs: CameraPrefs = { countdown: 0, grid: false, stabilizer: 'normal', video: null };
export const cameraPrefs = () => prefs;
export const keepCameraPrefs = (p: CameraPrefs) => {
  prefs = p;
};

export const nextCountdown = (n: CameraPrefs['countdown']): CameraPrefs['countdown'] =>
  n === 0 ? 3 : n === 3 ? 5 : n === 5 ? 10 : 0;

export const STABILIZER_LABEL: Record<Stabilizer, string> = { off: 'بدون', normal: 'عادي', strong: 'قوي' };

export const VIDEO_LABEL: Record<VideoMode, string> = { '4k60': '4K 60', '4k': '4K', hd60: 'HD 60', hd: 'HD' };

/** Mbit/s: H.265 needs about two thirds of H.264 for the same picture. 5 minutes always fit in one file. */
const RATE: Record<VideoMode, [hevc: number, avc: number]> = {
  '4k60': [30, 40],
  '4k': [20, 30],
  hd60: [14, 18],
  hd: [10, 12],
};

/** The chosen quality if this phone (and this lens side) has it, else its strongest. */
export function videoSetup(want: VideoMode | null, modes: VideoMode[], hevc: boolean) {
  const mode = want && modes.includes(want) ? want : (modes[0] ?? 'hd');
  return {
    mode,
    quality: mode.startsWith('4k') ? ('2160p' as const) : ('1080p' as const),
    fps: mode.endsWith('60') ? 60 : undefined,
    codec: hevc ? ('hevc' as const) : undefined,
    bitrate: RATE[mode][hevc ? 0 : 1] * 1_000_000,
  };
}
