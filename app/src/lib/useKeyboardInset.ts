import { useEffect, useState } from 'react';
import { Keyboard, LayoutAnimation, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KayfKeyboard } from '@modules/kayf-keyboard';

/**
 * Extra bottom space so inputs sit right on top of the keyboard on Android.
 * Android 15+ apps are edge-to-edge: the window no longer shrinks when the
 * keyboard opens, so we pad by the keyboard height ourselves (minus the bottom
 * safe area the screen already leaves). The height comes from Android's window
 * insets (`kayf-keyboard`); React Native's keyboard events are only a fallback.
 * iOS uses KeyboardAvoidingView; the web resizes on its own.
 */
export function useKeyboardInset(): number {
  const { bottom } = useSafeAreaInsets();
  const [height, setHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let last = 0;
    const apply = (h: number) => {
      // Insets animation = many small steps (already smooth); a big jump comes
      // from the poll or RN's event: animate that one.
      if (Math.abs(h - last) > 48)
        LayoutAnimation.configureNext(LayoutAnimation.create(160, 'easeInEaseOut', 'opacity'));
      last = h;
      setHeight(h);
    };
    if (KayfKeyboard) {
      KayfKeyboard.start();
      const sub = KayfKeyboard.addListener('onKeyboard', (e) => apply(e.height));
      return () => {
        sub.remove();
        KayfKeyboard?.stop();
      };
    }
    const show = Keyboard.addListener('keyboardDidShow', (e) => apply(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => apply(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  return Math.max(0, height - bottom);
}
