import { ReactNode, useEffect, useRef, useState } from 'react';
import { BackHandler, GestureResponderEvent, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Captured } from '@/camera/captured';
import { colors, spacing } from '@/theme';

const SWIPE = 45;

/** «لقطات متعددة»: look through them, drop the bad ones, then the caller's buttons send the rest together. */
export function ManyPreview({
  shots,
  onChange,
  onRetake,
  footer,
}: {
  shots: Captured[];
  onChange: (s: Captured[]) => void;
  onRetake: () => void;
  footer: ReactNode;
}) {
  const [at, setAt] = useState(0);
  const now = Math.min(at, shots.length - 1);
  const startX = useRef(0);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onRetake();
      return true;
    });
    return () => sub.remove();
  }, [onRetake]);

  /** Arabic reads right to left: the next one comes from the left. */
  function swiped(e: GestureResponderEvent) {
    const dx = e.nativeEvent.pageX - startX.current;
    if (Math.abs(dx) < SWIPE) return;
    setAt(Math.min(shots.length - 1, Math.max(0, now + (dx > 0 ? 1 : -1))));
  }

  return (
    <View style={styles.root}>
      <Image
        source={{ uri: shots[now]?.preview }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        resizeMethod="resize"
        fadeDuration={0}
      />
      <View
        style={StyleSheet.absoluteFill}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          startX.current = e.nativeEvent.pageX;
        }}
        onResponderRelease={swiped}
        accessible
        accessibilityLabel={`اللقطة ${now + 1} من ${shots.length}`}
      />
      <SafeAreaView style={StyleSheet.absoluteFill} edges={['top', 'bottom']} pointerEvents="box-none">
        <View style={styles.top}>
          <Pressable style={styles.round} onPress={onRetake} hitSlop={8} accessibilityLabel="إعادة التصوير">
            <Ionicons name="close" size={28} color="#fff" />
          </Pressable>
          <Text style={styles.count}>{`${now + 1} / ${shots.length}`}</Text>
          <Pressable
            style={styles.round}
            onPress={() => {
              const rest = shots.filter((_, i) => i !== now);
              if (rest.length) onChange(rest);
              else onRetake();
            }}
            hitSlop={8}
            accessibilityLabel="حذف هذه اللقطة"
          >
            <Ionicons name="trash" size={22} color="#fff" />
          </Pressable>
        </View>
        <View style={{ flex: 1 }} pointerEvents="none" />
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {shots.map((s, i) => (
              <Pressable key={s.preview} onPress={() => setAt(i)} accessibilityLabel={`لقطة ${i + 1}`}>
                <Image source={{ uri: s.preview }} style={[styles.thumb, i === now && styles.thumbOn]} />
              </Pressable>
            ))}
          </ScrollView>
        </View>
        {footer}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.sm },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderRadius: 14,
    overflow: 'hidden',
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  strip: { gap: 6, paddingHorizontal: spacing.md, flexGrow: 1, justifyContent: 'center' },
  thumb: { width: 44, height: 60, borderRadius: 8, borderWidth: 2, borderColor: 'transparent', opacity: 0.7 },
  thumbOn: { borderColor: colors.primaryLight, opacity: 1 },
});
