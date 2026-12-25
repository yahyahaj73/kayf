import { ComponentProps } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@/theme';

/** The round header button (e.g. «إضافة صديق»). */
export function RoundButton({
  icon,
  label,
  onPress,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.round} onPress={onPress} accessibilityLabel={label} hitSlop={8}>
      <Ionicons name={icon} size={26} color={colors.primaryLight} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  round: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
