import { useEffect, useRef } from 'react';
import { useIsFocused } from 'expo-router';
import { KayfScreen } from '@modules/kayf-screen';
import type { Capture } from './engine';

/**
 * Only in a chat with «تعطيل المشاركة» (the screen is protected, so captures
 * come out black): an attempt to take a screenshot (Android 14+) or record the
 * screen (Android 15+) is reported to the friend («حاول التقاط الشاشة»).
 * Normal chats: captures are allowed and nobody is told (owner's choice).
 * Android may block a protected window without telling the app; then the
 * block still works but no notice is sent. Older Android / browsers: no signal.
 * Only the screen in front reports, so a chat under the media viewer stays quiet.
 */
let watchers = 0;

export function useCaptureNotices(enabled: boolean, onCapture: (what: Capture) => void) {
  const cb = useRef(onCapture);
  cb.current = onCapture;
  const focused = useIsFocused();

  useEffect(() => {
    if (!KayfScreen || !focused || !enabled) return;
    const shot = KayfScreen.addListener('onScreenshot', () => cb.current('screenshot'));
    const rec = KayfScreen.addListener('onRecording', (e) => {
      if (e.recording) cb.current('recording'); // once per recording, when it starts
    });
    if (watchers++ === 0) KayfScreen.start();
    return () => {
      shot.remove();
      rec.remove();
      if (--watchers === 0) KayfScreen?.stop();
    };
  }, [focused, enabled]);
}
