import { ComponentProps, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, Text, Vibration, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

/** Pulled up this far = done. */
const PULL = 80;
/** A finger that moved less than this is a tap. */
const TAP = 8;

/**
 * «رد» / «رفض» of a ringing call, like the phone's own: pull the button up, or
 * tap it. It follows the finger and springs back when let go too early.
 */
export function SwipeButton({
  icon,
  label,
  color,
  down,
  onDone,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  color: string;
  /** The receiver lies down (decline). */
  down?: boolean;
  onDone: () => void;
}) {
  const y = useRef(new Animated.Value(0)).current;
  const hint = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;
  const used = useRef(false);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(hint, { toValue: 1, duration: 1300, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [hint]);

  const pan = useMemo(() => {
    const finish = () => {
      if (used.current) return;
      used.current = true;
      done.current();
    };
    let ready = false;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        ready = false;
      },
      onPanResponderMove: (_, g) => {
        y.setValue(Math.max(-PULL * 1.3, Math.min(0, g.dy)));
        const now = g.dy <= -PULL;
        if (now && !ready) Vibration.vibrate(15);
        ready = now;
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy <= -PULL || (Math.abs(g.dy) < TAP && Math.abs(g.dx) < TAP)) return finish();
        Animated.spring(y, { toValue: 0, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(y, { toValue: 0, useNativeDriver: true }).start();
      },
    });
  }, [y]);

  // Two small arrows running upwards.
  const arrow = (from: number) => (
    <Animated.View
      style={{
        opacity: hint.interpolate({ inputRange: [0, from, from + 0.25, 1], outputRange: [0.15, 0.15, 0.9, 0.15] }),
      }}
    >
      <Ionicons name="chevron-up" size={22} color="#fff" style={{ marginVertical: -5 }} />
    </Animated.View>
  );

  return (
    <View style={styles.wrap}>
      <View pointerEvents="none">
        {arrow(0.4)}
        {arrow(0.1)}
      </View>
      <Animated.View
        {...pan.panHandlers}
        style={[styles.btn, { backgroundColor: color, transform: [{ translateY: y }] }]}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="انقر أو اسحب لفوق"
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={() => done.current()}
      >
        <Ionicons name={icon} size={32} color="#fff" style={down ? { transform: [{ rotate: '135deg' }] } : undefined} />
      </Animated.View>
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 6, flex: 1, maxWidth: 110 },
  btn: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  text: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
