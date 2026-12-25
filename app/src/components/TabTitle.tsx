import { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, font, spacing } from '@/theme';

/** Big tab title with the purple underline (the كيف design), and an optional button beside it. */
export function TabTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={styles.row}>
      <View>
        <Text style={styles.title}>{title}</Text>
        <View style={styles.underline} />
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  title: { ...font.title, color: colors.text, fontSize: 28 },
  underline: {
    height: 4,
    width: '80%',
    borderRadius: 2,
    backgroundColor: colors.primary,
    marginTop: 6,
  },
});
