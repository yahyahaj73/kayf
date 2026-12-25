import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { API_URL } from '@/config';
import { CallRoute, callRoute, RouteKind } from './route';

/** Native side of calls (app/modules/kayf-call): ringtone, routing, ongoing-call service. */
interface KayfCallNative {
  setup(api: string): void;
  startRinging(): void;
  stopRinging(): void;
  startRingback(): void;
  stopRingback(): void;
  startCall(name: string): void;
  pickRoute(kind: RouteKind): void;
  addListener(event: 'onRoute', cb: (r: CallRoute) => void): unknown;
  /** Video: the speaker, unless a headset is connected. True = speaker. */
  videoRoute(): boolean;
  stopCall(): void;
  /** Records silence while on, below WebRTC's own mute. */
  muteMic(on: boolean): void;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<KayfCallNative>('KayfCall') : null;
const safe = (fn: () => void) => {
  try {
    fn();
  } catch {
    /* never break a call over a sound */
  }
};

// The ringing `calls` channel must exist before a call push arrives.
safe(() => native?.setup(API_URL));
safe(() => native?.addListener('onRoute', callRoute.set));

export const callSound = {
  startRinging: () => safe(() => native?.startRinging()),
  stopRinging: () => safe(() => native?.stopRinging()),
  startRingback: () => safe(() => native?.startRingback()),
  stopRingback: () => safe(() => native?.stopRingback()),
  /** In-call audio mode, earpiece, proximity sensor, «مكالمة جارية» notification. */
  startCall: (name: string) => safe(() => native?.startCall(name)),
  pickRoute: (kind: RouteKind) => safe(() => native?.pickRoute(kind)),
  /** Video: the speaker, unless a headset is connected. */
  videoRoute: () => safe(() => void native?.videoRoute()),
  muteMic: (on: boolean) => safe(() => native?.muteMic(on)),
  canSwitchSpeaker: !!native,
  stopCall: () => safe(() => native?.stopCall()),
};
