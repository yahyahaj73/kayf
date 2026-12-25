import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface KayfPlaceNative {
  /** Where the phone is now (needs the location permission). Rejects after `timeoutMs`. */
  current(timeoutMs: number): Promise<{ lat: number; lng: number; acc?: number }>;
  /** Is the phone's location switched on at all? */
  enabled(): boolean;
  openLocationSettings(): void;
  /**
   * «موقع مباشر»: a service with its own notification sends the position to `url`
   * until `until` (ms), «إيقاف», or the server says it is over.
   */
  startLive(id: string, url: string, token: string, until: number): Promise<void>;
  stopLive(id: string): void;
  /** One number from the phone's own contacts screen (no contacts permission). */
  pickContact(): Promise<{ name: string; phone: string } | null>;
}

export const KayfPlace: KayfPlaceNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<KayfPlaceNative>('KayfPlace') : null;
