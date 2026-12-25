import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { COLORS } from '@/editor/types';

export function ColorRow({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="always"
    >
      {COLORS.map((c) => (
        <Pressable
          key={c}
          onPress={() => onPick(c)}
          style={[styles.ring, c === value && { borderColor: '#fff' }]}
          accessibilityLabel={`لون ${c}`}
          accessibilityState={{ selected: c === value }}
        >
          <View style={[styles.dot, { backgroundColor: c }]} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 4, paddingHorizontal: 12, alignItems: 'center' },
  ring: { padding: 3, borderRadius: 20, borderWidth: 2, borderColor: 'transparent' },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
});
