import { StyleSheet, Text } from 'react-native';
import { colors } from '@/theme';

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <Text style={styles.text}>{message}</Text>;
}

const styles = StyleSheet.create({
  text: { color: colors.danger, textAlign: 'center', fontSize: 14 },
});
