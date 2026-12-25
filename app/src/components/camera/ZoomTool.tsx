import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { zoomLabel } from '@/camera/useZoom';

/** Closes by itself when nothing is picked. */
const OPEN_MS = 3000;

/**
 * The zoom in the side strip: one round button with the zoom of now (1x). A tap
 * opens the values under it (1 · 5 · 10 · 50 · 100, whatever this phone has); a
 * pick closes them. Pinch and slide still reach everything in between.
 */
export function ZoomTool({
  stops,
  zoom,
  onZoom,
  onDetails,
}: {
  stops: number[];
  zoom: number;
  onZoom: (z: number) => void;
  /** Held down (the owner): what the phone gives apps. */
  onDetails?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  function toggle() {
    stop();
    if (!open) timer.current = setTimeout(() => setOpen(false), OPEN_MS);
    setOpen(!open);
  }

  if (!stops.length) return null;
  return (
    <View style={open && styles.pill}>
      <Pressable
        style={[styles.round, open && styles.plain]}
        onPress={toggle}
        onLongPress={onDetails}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`الزوم ${zoomLabel(zoom)}`}
      >
        <Text style={[styles.text, styles.now]} numberOfLines={1}>
          {zoomLabel(zoom)}
        </Text>
      </Pressable>
      {open
        ? stops.map((s) => (
            <Pressable
              key={s}
              style={({ pressed }) => [styles.stop, pressed && styles.pressed]}
              onPress={() => {
                stop();
                setOpen(false);
                onZoom(s);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: Math.abs(s - zoom) < 0.05 }}
              accessibilityLabel={`زوم ${zoomLabel(s)}`}
            >
              <Text style={[styles.text, Math.abs(s - zoom) < 0.05 && styles.now]} numberOfLines={1}>
                {zoomLabel(s).replace('x', '')}
              </Text>
            </Pressable>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.5)', paddingBottom: 4 },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  plain: { backgroundColor: 'transparent' },
  stop: { width: 44, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: 'rgba(255,255,255,0.2)' },
  text: { color: '#fff', fontSize: 14, fontWeight: '700' },
  now: { color: '#FACC15', fontSize: 14, fontWeight: '800' },
});
