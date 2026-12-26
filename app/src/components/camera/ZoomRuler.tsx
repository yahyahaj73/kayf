import { useMemo, useRef } from 'react';
import { GestureResponderEvent, StyleSheet, Text, Vibration, View } from 'react-native';
import { zoomLabel } from '@/camera/useZoom';

/** The wheel: its size, how much of it is seen each way, and how far ×2 is along it. */
const R = 176;
const SEEN = 42;
const DOUBLE = 27;
const HEIGHT = 112;
const TOP = 34;
/** Tapping this near a number jumps to it (degrees). */
const NEAR = 7;

const MAJOR = [0.5, 0.6, 1, 2, 5, 10, 20, 50, 100, 200];
const angle = (from: number, to: number) => Math.log2(to / from) * DOUBLE;
const round = (z: number) => Math.round(z * 10) / 10;

/** Marks close enough to read, further apart as the numbers grow. */
function marks(min: number, max: number) {
  const out: { z: number; major: boolean }[] = [];
  for (
    let z = min;
    z <= max + 0.001;
    z = round(z + (z < 1.995 ? 0.1 : z < 4.95 ? 0.5 : z < 9.95 ? 1 : z < 49.5 ? 5 : 10))
  )
    out.push({ z, major: MAJOR.includes(z) || z === min });
  const last = round(max);
  if (out[out.length - 1]?.z !== last) out.push({ z: last, major: true });
  return out;
}

/**
 * The zoom as a curved ruler around the shutter: turn it with a finger, 0.1 at a
 * time, from this phone's widest to its closest. A tap on a number jumps there.
 */
export function ZoomRuler({
  min,
  max,
  zoom,
  onZoom,
  onDetails,
}: {
  min: number;
  max: number;
  zoom: number;
  onZoom: (z: number) => void;
  /** Held on the value (the owner): what the phone gives apps. */
  onDetails?: () => void;
}) {
  const all = useMemo(() => marks(round(min), max), [min, max]);
  const start = useRef({ x: 0, zoom: 1, moved: false });
  const last = useRef(zoom);
  const width = useRef(0);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);

  function set(z: number) {
    const next = Math.min(max, Math.max(min, round(z)));
    if (next === last.current) return;
    // A light tap in the hand on every whole number passed.
    if (Math.floor(next + 1e-6) !== Math.floor(last.current + 1e-6)) Vibration.vibrate(8);
    last.current = next;
    onZoom(next);
  }

  function grant(e: GestureResponderEvent) {
    last.current = round(zoom);
    start.current = { x: e.nativeEvent.pageX, zoom, moved: false };
    if (onDetails)
      hold.current = setTimeout(() => {
        start.current.moved = true;
        onDetails();
      }, 700);
  }

  function letGo() {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  }

  function move(e: GestureResponderEvent) {
    const dx = e.nativeEvent.pageX - start.current.x;
    if (!start.current.moved && Math.abs(dx) < 5) return;
    letGo();
    start.current.moved = true;
    // The wheel follows the finger: to the left brings the bigger numbers.
    set(start.current.zoom * Math.pow(2, (-dx / R) * (180 / Math.PI / DOUBLE)));
  }

  function release(e: GestureResponderEvent) {
    letGo();
    if (start.current.moved) return;
    const x = e.nativeEvent.locationX - width.current / 2;
    const deg = (Math.asin(Math.max(-1, Math.min(1, x / R))) * 180) / Math.PI;
    if (Math.abs(deg) < NEAR) return set(1); // the value itself: back to 1x
    const hit = all
      .filter((m) => m.major)
      .map((m) => ({ z: m.z, off: Math.abs(angle(zoom, m.z) - deg) }))
      .sort((a, b) => a.off - b.off)[0];
    if (hit && hit.off < NEAR) set(hit.z);
  }

  return (
    <View
      style={styles.root}
      onLayout={(e) => {
        width.current = e.nativeEvent.layout.width;
      }}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={grant}
      onResponderMove={move}
      onResponderRelease={release}
      onResponderTerminate={letGo}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="الزوم"
      accessibilityValue={{ text: zoomLabel(zoom) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => set(zoom + (e.nativeEvent.actionName === 'increment' ? 0.5 : -0.5))}
    >
      {all.map((m) => {
        const a = angle(zoom, m.z);
        if (Math.abs(a) > SEEN) return null;
        const fade = 1 - Math.max(0, Math.abs(a) - SEEN * 0.6) / (SEEN * 0.4);
        return (
          // Each mark is turned around the middle of the wheel.
          <View
            key={m.z}
            pointerEvents="none"
            style={[styles.arm, { opacity: fade, transform: [{ rotate: `${a}deg` }] }]}
          >
            <View style={[styles.tick, m.major && styles.major]} />
            {m.major && Math.abs(a) > 9 ? <Text style={styles.number}>{zoomLabel(m.z).replace('x', '')}</Text> : null}
          </View>
        );
      })}
      <View pointerEvents="none" style={styles.pointer} />
      <View pointerEvents="none" style={styles.value}>
        <Text style={styles.valueText}>{zoomLabel(zoom)}</Text>
      </View>
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 } as const;

const styles = StyleSheet.create({
  // Real pixels: small numbers on the left also in a right-to-left app.
  root: {
    width: 250,
    height: HEIGHT,
    alignSelf: 'center',
    overflow: 'hidden',
    direction: 'ltr',
    marginBottom: -40,
    userSelect: 'none',
  },
  arm: {
    position: 'absolute',
    left: 125 - 20,
    top: TOP,
    width: 40,
    // Twice the radius high, so turning it turns around the wheel's middle.
    height: R * 2,
    alignItems: 'center',
  },
  tick: { width: 1.5, height: 9, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.75)' },
  major: { width: 2, height: 14, backgroundColor: '#fff' },
  number: { color: '#fff', fontSize: 12, fontWeight: '700', marginTop: 3, ...shadow },
  pointer: {
    position: 'absolute',
    left: 125 - 1.5,
    top: TOP - 4,
    width: 3,
    height: 22,
    borderRadius: 2,
    backgroundColor: '#FACC15',
  },
  value: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  valueText: { color: '#FACC15', fontSize: 20, fontWeight: '800', ...shadow },
});
