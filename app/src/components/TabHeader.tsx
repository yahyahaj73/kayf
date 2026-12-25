import { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, font, spacing } from '@/theme';

/** Large title for tab screens, with an optional action icon. */
export function TabHeader({
  title,
  action,
}: {
  title: string;
  action?: {
    icon: ComponentProps<typeof Ionicons>['name'];
    label: string;
    onPress: () => void;
  };
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.title}>{title}</Text>
      {action && (
        <Pressable onPress={action.onPress} hitSlop={10} accessibilityLabel={action.label} style={styles.action}>
          <Ionicons name={action.icon} size={24} color={colors.text} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  title: { ...font.title, color: colors.text },
  action: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
