import { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, font, spacing } from '@/theme';

export function EmptyState({
  icon,
  title,
  text,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  text?: string;
}) {
  return (
    <View style={styles.wrap}>
      <Ionicons name={icon} size={56} color={colors.primaryLight} />
      <Text style={styles.title}>{title}</Text>
      {text ? <Text style={styles.text}>{text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.xl,
  },
  title: { ...font.heading, color: colors.text, textAlign: 'center' },
  text: { ...font.body, color: colors.textMuted, textAlign: 'center' },
});
