import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import type { EventSubscription } from 'expo';

interface KayfKeyboardNative {
  start(): void;
  stop(): void;
  addListener(event: 'onKeyboard', cb: (e: { height: number; bottomInset: number }) => void): EventSubscription;
}

/** The keyboard height from Android's window insets (edge-to-edge safe). Null elsewhere. */
export const KayfKeyboard: KayfKeyboardNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<KayfKeyboardNative>('KayfKeyboard') : null;
