import { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { alignRight, colors, radius, spacing } from '@/theme';

/** One tappable row with a round check on the end (friends, story targets). */
export function PickRow({
  on,
  title,
  subtitle,
  leading,
  trailing,
  onPress,
}: {
  on: boolean;
  title: string;
  subtitle?: string;
  leading: ReactNode;
  /** Extra button before the check (e.g. ✎). */
  trailing?: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={title}
    >
      {leading}
      <View style={{ flex: 1 }}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {!!subtitle && <Text style={styles.sub}>{subtitle}</Text>}
      </View>
      {trailing}
      <Ionicons
        name={on ? 'checkmark-circle' : 'ellipse-outline'}
        size={26}
        color={on ? colors.primaryLight : colors.textFaint}
      />
    </Pressable>
  );
}

/** Round icon used as `leading` for non-person rows. */
export function PickIcon({ name, bg = colors.primary }: { name: keyof typeof Ionicons.glyphMap; bg?: string }) {
  return (
    <View style={[styles.icon, { backgroundColor: bg }]}>
      <Ionicons name={name} size={20} color="#fff" />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  title: { color: colors.text, fontSize: 16, textAlign: alignRight },
  sub: { color: colors.textMuted, fontSize: 12, textAlign: alignRight, marginTop: 2 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
