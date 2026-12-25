import { useRef } from 'react';
import { GestureResponderEvent, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@/theme';

/** Slide this far towards 🔒 while holding: recording continues hands-free. */
const LOCK_DX = 70;
const HOLD_MS = 300;

/**
 * The big button: tap = photo, hold = video, hold and slide up = closer, slide
 * to 🔒 = goes on without the finger (tap again to stop).
 */
export function Shutter({
  enabled,
  recording,
  locked,
  onTap,
  onHold,
  onHoldEnd,
  onLock,
  onSlide,
}: {
  enabled: boolean;
  recording: boolean;
  locked: boolean;
  onTap: () => void;
  onHold: () => void;
  /** The finger is up (or the locked recording was tapped). */
  onHoldEnd: () => void;
  onLock: () => void;
  /** Upwards since the touch, in points. `null` = a new touch starts. */
  onSlide: (up: number | null) => void;
}) {
  const start = useRef({ x: 0, y: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holding = useRef(false);
  const stopping = useRef(false);

  function grant(e: GestureResponderEvent) {
    start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
    onSlide(null);
    if (recording && locked) {
      stopping.current = true;
      return;
    }
    holding.current = false;
    timer.current = setTimeout(() => {
      holding.current = true;
      onHold();
    }, HOLD_MS);
  }

  function move(e: GestureResponderEvent) {
    if (!holding.current || locked) return;
    // A small dead zone, so a still finger doesn't zoom.
    const up = start.current.y - e.nativeEvent.pageY;
    onSlide(Math.max(0, Math.abs(up) - 24) * Math.sign(up));
    if (start.current.x - e.nativeEvent.pageX > LOCK_DX) onLock();
  }

  function release() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (stopping.current) {
      stopping.current = false;
      return onHoldEnd();
    }
    if (!holding.current) return onTap();
    holding.current = false;
    if (!locked) onHoldEnd();
  }

  return (
    <View style={styles.wrap}>
      {recording && (
        <View style={[styles.lock, locked && styles.lockOn]} pointerEvents="none">
          <Ionicons name={locked ? 'lock-closed' : 'lock-open'} size={20} color="#fff" />
        </View>
      )}
      <View
        onStartShouldSetResponder={() => enabled}
        onMoveShouldSetResponder={() => false}
        onResponderTerminationRequest={() => false}
        onResponderGrant={grant}
        onResponderMove={move}
        onResponderRelease={release}
        onResponderTerminate={release}
        style={[shutterStyle.ring, recording && shutterStyle.on, locked && styles.square]}
        accessible
        accessibilityRole="button"
        accessibilityLabel="تصوير"
      />
    </View>
  );
}

export const shutterStyle = StyleSheet.create({
  ring: { width: 78, height: 78, borderRadius: 39, borderWidth: 5, borderColor: '#fff' },
  on: { backgroundColor: colors.danger, transform: [{ scale: 1.2 }] },
});

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  square: { borderRadius: 18 },
  // To the left of the shutter (slide to it, like Snapchat).
  lock: {
    position: 'absolute',
    right: 100,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockOn: { backgroundColor: colors.primary },
});
