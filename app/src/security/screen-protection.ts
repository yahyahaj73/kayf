import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

/**
 * Blocks screenshots and screen recording while `enabled` is true (native
 * only; browsers cannot block screenshots).
 *
 * Each caller uses its own key, so a screen that must always be protected
 * (e.g. a future chat screen) stays protected even when the app-wide
 * protection is off for the owner.
 */
export function useScreenCaptureBlocked(key: string, enabled: boolean) {
  useEffect(() => {
    if (Platform.OS === 'web' || !enabled) return;
    ScreenCapture.preventScreenCaptureAsync(key).catch(() => undefined);
    return () => {
      ScreenCapture.allowScreenCaptureAsync(key).catch(() => undefined);
    };
  }, [key, enabled]);
}
