import { Children, ComponentProps, ReactElement, ReactNode, cloneElement, isValidElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radius, spacing } from '@/theme';

interface RowProps {
  title: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  iconColor?: string;
  subtitle?: string;
  badge?: number;
  onPress?: () => void;
  right?: ReactNode;
  danger?: boolean;
  /** Pressable without looking it (no arrow, no pressed look). */
  quiet?: boolean;
  /** Set by Section on its last row to drop the separator line. */
  isLast?: boolean;
}

/** One row in a settings-style card: icon, label, optional badge and chevron. */
export function ListRow({ title, icon, iconColor, subtitle, badge, onPress, right, danger, quiet, isLast }: RowProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.row, isLast && styles.lastRow, pressed && onPress && !quiet && { opacity: 0.7 }]}
    >
      {icon && <Ionicons name={icon} size={24} color={iconColor ?? colors.primaryLight} />}
      <View style={styles.texts}>
        <Text style={[styles.title, danger && { color: colors.danger }]}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {!!badge && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
      {right ?? (onPress && !quiet && <Ionicons name="chevron-back" size={20} color={colors.textMuted} />)}
    </Pressable>
  );
}

/** Rounded card that groups rows with hairline separators. */
export function Section({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {rows.map((row, i) =>
        i === rows.length - 1 ? cloneElement(row as ReactElement<RowProps>, { isLast: true }) : row,
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  lastRow: { borderBottomWidth: 0 },
  texts: { flex: 1 },
  title: { color: colors.text, fontSize: 16 },
  subtitle: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  badge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: { color: colors.text, fontSize: 13, fontWeight: '700' },
});
