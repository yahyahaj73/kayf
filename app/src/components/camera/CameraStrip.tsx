import { ComponentProps, ReactNode, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@/theme';

export interface StripTool {
  key: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  /** Instead of an icon: «4K 60». */
  text?: string;
  label: string;
  on?: boolean;
  onPress: () => void;
}

/**
 * The tools down the right side: flip,
 * flash under it, sounds, zoom, then an arrow that opens the rest with their names.
 */
export function CameraStrip({
  top,
  main,
  zoom,
  more,
  panel,
}: {
  /** Above the tools: back / close. */
  top?: ReactNode;
  main: StripTool[];
  /** Under the main tools: the zoom, which opens its own strip. */
  zoom?: ReactNode;
  more: StripTool[];
  /** Beside the tools (the ring light's sliders). */
  panel?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const row = (t: StripTool) => (
    <Pressable
      key={t.key}
      style={styles.row}
      onPress={t.onPress}
      hitSlop={{ top: 2, bottom: 2, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={t.label}
      accessibilityState={t.on !== undefined ? { selected: t.on } : undefined}
    >
      <View style={[styles.round, t.on && styles.roundOn]}>
        {t.text ? (
          <Text style={styles.text}>{t.text.replace(' ', '\n')}</Text>
        ) : (
          <Ionicons name={t.icon!} size={24} color="#fff" />
        )}
      </View>
      {open ? <Text style={styles.label}>{t.label}</Text> : null}
    </Pressable>
  );
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.column} pointerEvents="box-none">
        {top ? <View style={styles.round0}>{top}</View> : null}
        {main.map(row)}
        {zoom}
        {open ? more.map(row) : null}
        {more.length ? (
          <Pressable
            style={styles.round0}
            onPress={() => setOpen(!open)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={open ? 'إخفاء الأدوات' : 'باقي الأدوات'}
          >
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={26} color="#fff" />
            {/* Something in there is on. */}
            {!open && more.some((m) => m.on) ? <View style={styles.dot} /> : null}
          </Pressable>
        ) : null}
      </View>
      {panel}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 8, start: 8, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  column: { gap: 6, alignItems: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  round0: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  roundOn: { backgroundColor: colors.primary },
  text: { color: '#fff', fontSize: 13, lineHeight: 15, fontWeight: '800', textAlign: 'center' },
  label: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowRadius: 5,
  },
  dot: {
    position: 'absolute',
    top: 6,
    end: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primaryLight,
  },
});
