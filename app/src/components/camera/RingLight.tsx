import { useEffect, useState } from 'react';
import { AppState, GestureResponderEvent, I18nManager, StyleSheet, Text, View } from 'react-native';
import { alignRight, colors, radius, spacing } from '@/theme';
import { KayfScreen } from '../../../modules/kayf-screen';

/** Both 0..1. Warmth: white → warm cream. */
export interface Light {
  strength: number;
  warmth: number;
}

// Kept while the app is open, so the next selfie looks the same.
let last: Light = { strength: 0.6, warmth: 0.6 };

/** Front-camera flash: while on, the screen is at full brightness (this app's window only). */
export function useRingLight(on: boolean) {
  const [value, setValue] = useState(last);
  useEffect(() => {
    if (!on) return;
    KayfScreen?.setBrightness(1);
    const sub = AppState.addEventListener('change', (s) => KayfScreen?.setBrightness(s === 'active' ? 1 : -1));
    return () => {
      sub.remove();
      KayfScreen?.setBrightness(-1);
    };
  }, [on]);
  return {
    value,
    set: (l: Light) => {
      last = l;
      setValue(l);
    },
  };
}

const mix = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);

/** Glowing screen edges with a soft inner fade, like a ring light. The middle stays clear. */
export function RingLight({ light }: { light: Light }) {
  const color = `rgb(255,${mix(255, 226, light.warmth)},${mix(255, 160, light.warmth)})`;
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
          boxShadow: [
            {
              inset: true,
              offsetX: 0,
              offsetY: 0,
              blurRadius: mix(30, 70, light.strength),
              spreadDistance: mix(14, 70, light.strength),
              color,
            },
          ],
        },
      ]}
      pointerEvents="none"
    />
  );
}

const TRACK = 170;

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const at = (e: GestureResponderEvent) => {
    const x = Math.min(1, Math.max(0, e.nativeEvent.locationX / TRACK));
    onChange(I18nManager.isRTL ? 1 - x : x);
  };
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={styles.touch}
        onStartShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={at}
        onResponderMove={at}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      >
        <View style={styles.track} pointerEvents="none">
          <View style={[styles.fill, { width: Math.max(8, value * TRACK) }]} />
        </View>
      </View>
    </View>
  );
}

/** Under ⚡: how strong and how warm the light is. */
export function RingLightPanel({ light, onChange }: { light: Light; onChange: (l: Light) => void }) {
  return (
    <View style={styles.panel}>
      <Slider label="القوة" value={light.strength} onChange={(strength) => onChange({ ...light, strength })} />
      <Slider label="الدفء" value={light.warmth} onChange={(warmth) => onChange({ ...light, warmth })} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { color: '#fff', fontSize: 14, width: 44, textAlign: alignRight },
  touch: { width: TRACK, height: 36, justifyContent: 'center' },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.primaryLight },
});
