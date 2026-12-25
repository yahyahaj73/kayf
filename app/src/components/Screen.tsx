import { ReactNode, useEffect, useRef } from 'react';
import {
  HostInstance,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ScrollViewInstance,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, Edge } from 'react-native-safe-area-context';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { colors, spacing } from '@/theme';

interface Props {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
  padded?: boolean;
}

/**
 * A screen. With `scroll`, the content moves above the keyboard on Android
 * (edge-to-edge) and the focused field is scrolled into view.
 */
export function Screen({ children, scroll, edges = ['top', 'bottom'], padded = true }: Props) {
  const keyboard = useKeyboardInset();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const frame = useRef<HostInstance>(null);
  const offset = useRef(0);

  // When the keyboard opens, keep the field being typed in visible above it.
  useEffect(() => {
    if (!scroll || keyboard === 0 || Platform.OS !== 'android') return;
    const t = setTimeout(() => {
      const input = TextInput.State.currentlyFocusedInput?.();
      const sv = scrollRef.current;
      if (!input || !sv || !frame.current) return;
      input.measureInWindow((_x, y, _w, h) => {
        frame.current?.measureInWindow((_sx, sy, _sw, sh) => {
          const visibleBottom = sy + sh - 16;
          if (y + h > visibleBottom) sv.scrollTo({ y: offset.current + (y + h - visibleBottom), animated: true });
        });
      });
    }, 60);
    return () => clearTimeout(t);
  }, [keyboard, scroll]);

  const content = <View style={[styles.content, padded && styles.padded]}>{children}</View>;
  return (
    <SafeAreaView style={styles.safe} edges={edges}>
      <KeyboardAvoidingView
        style={[styles.safe, scroll && { paddingBottom: keyboard }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {scroll ? (
          <View ref={frame} style={styles.safe} collapsable={false}>
            <ScrollView
              ref={scrollRef}
              contentContainerStyle={{ flexGrow: 1 }}
              keyboardShouldPersistTaps="handled"
              onScroll={(e) => (offset.current = e.nativeEvent.contentOffset.y)}
              scrollEventThrottle={32}
            >
              {content}
            </ScrollView>
          </View>
        ) : (
          content
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1 },
  padded: { padding: spacing.md },
});
