import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Focus, useExposure } from '@/camera/useExposure';
import { colors } from '@/theme';

const BOX = 76;
const LINE = 150;

const TONE: Record<Focus, string> = { busy: '#fff', sharp: '#4ADE80', soft: '#fff', fixed: 'transparent' };

/** Shrinks onto the spot while the camera focuses, green once it is sharp. */
function FocusBox({ x, y, focus }: { x: number; y: number; focus: Focus }) {
  const size = useRef(new Animated.Value(1.5)).current;
  const busy = focus === 'busy';
  useEffect(() => {
    const run = busy
      ? Animated.loop(
          Animated.sequence([
            Animated.timing(size, { toValue: 1.1, duration: 260, useNativeDriver: true }),
            Animated.timing(size, { toValue: 1.25, duration: 260, useNativeDriver: true }),
          ]),
        )
      : Animated.spring(size, { toValue: 1, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [busy, size]);
  return (
    <Animated.View
      style={[
        styles.box,
        { left: x - BOX / 2, top: y - BOX / 2, borderColor: TONE[focus], transform: [{ scale: size }] },
      ]}
      pointerEvents="none"
      accessibilityLabel={focus === 'sharp' ? 'واضح' : undefined}
    />
  );
}

/** The square where the finger touched, the sun on its line, the value and 🔒. */
export function ExposureDial({ e, width }: { e: ReturnType<typeof useExposure>; width: number }) {
  if (!e.spot) {
    if (!e.locked) return null;
    return (
      <View style={styles.chipWrap} pointerEvents="box-none">
        <Pressable style={styles.chip} onPress={e.toggleLock} hitSlop={10} accessibilityLabel="فتح قفل الإضاءة">
          <Ionicons name="lock-closed" size={14} color="#fff" />
          <Text style={styles.chipText}>الإضاءة مقفولة</Text>
        </Pressable>
      </View>
    );
  }
  // The line on the side that has room.
  const left = e.spot.x > width - 140;
  const side = left ? e.spot.x - BOX / 2 - 40 : e.spot.x + BOX / 2 + 8;
  return (
    <View style={[StyleSheet.absoluteFill, styles.ltr]} pointerEvents="box-none">
      <FocusBox key={`${e.spot.x}-${e.spot.y}`} x={e.spot.x} y={e.spot.y} focus={e.focus} />
      {e.available ? (
        <View style={[styles.line, { left: side, top: e.spot.y - LINE / 2 }]} pointerEvents="none">
          <View style={styles.dots} />
          <View style={[styles.sun, { top: LINE / 2 - 16 - e.at * (LINE / 2 - 16) }]}>
            <Ionicons name="sunny" size={26} color={e.locked ? '#FACC15' : '#fff'} />
          </View>
        </View>
      ) : null}
      {e.available && e.ev !== 0 ? (
        <Text
          style={[styles.value, { top: e.spot.y - 14 - e.at * (LINE / 2 - 16), left: left ? side - 52 : side + 34 }]}
        >
          {`${e.ev > 0 ? '+' : '−'}${Math.abs(e.ev).toFixed(1)}`}
        </Text>
      ) : null}
      <Pressable
        style={[styles.lock, { left: e.spot.x - 21, top: e.spot.y + BOX / 2 + 10 }, e.locked && styles.lockOn]}
        onPress={e.toggleLock}
        hitSlop={8}
        accessibilityRole="switch"
        accessibilityState={{ checked: e.locked }}
        accessibilityLabel="قفل الإضاءة"
      >
        <Ionicons name={e.locked ? 'lock-closed' : 'lock-open'} size={20} color={e.locked ? '#111' : '#fff'} />
      </Pressable>
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 4 } as const;

const styles = StyleSheet.create({
  // Real pixels, not mirrored.
  ltr: { direction: 'ltr' },
  box: { position: 'absolute', width: BOX, height: BOX, borderWidth: 2, borderRadius: 10 },
  line: { position: 'absolute', width: 32, height: LINE, alignItems: 'center' },
  dots: { width: 0, height: LINE, borderLeftWidth: 2, borderStyle: 'dotted', borderColor: 'rgba(255,255,255,0.8)' },
  sun: { position: 'absolute', width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  value: { position: 'absolute', width: 52, color: '#fff', fontSize: 20, fontWeight: '600', ...shadow },
  lock: {
    position: 'absolute',
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockOn: { backgroundColor: '#FACC15' },
  chipWrap: { position: 'absolute', top: 60, left: 0, right: 0, alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
