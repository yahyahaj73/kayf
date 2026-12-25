import { StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@/theme';

/** The picture of «الرسائل المحفوظة». */
export function SavedAvatar({ size }: { size: number }) {
  return (
    <View style={[styles.box, { width: size, height: size, borderRadius: size / 2 }]}>
      <Ionicons name="bookmark" size={size * 0.48} color="#fff" />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});
