import { ComponentProps } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MAX_FILE_TEXT } from '@/chat/media/types';
import { colors, radius, spacing } from '@/theme';

export type Attach = 'media' | 'file' | 'place' | 'contact' | 'music' | 'list' | 'quick';

const ITEMS: { key: Attach; label: string; icon: ComponentProps<typeof Ionicons>['name']; color: string }[] = [
  { key: 'media', label: 'الصور', icon: 'images', color: '#3B82F6' },
  { key: 'file', label: 'ملف', icon: 'document', color: '#7C4DFF' },
  { key: 'place', label: 'الموقع', icon: 'location', color: '#22A565' },
  { key: 'contact', label: 'جهة اتصال', icon: 'person', color: '#E08A1E' },
  { key: 'music', label: 'موسيقى', icon: 'musical-notes', color: '#E0457B' },
  { key: 'list', label: 'قائمة مهام', icon: 'checkbox', color: '#0EA5A5' },
  { key: 'quick', label: 'ردود سريعة', icon: 'flash', color: '#C2410C' },
];

/** 📎: a strip of what can be sent, moved sideways with the finger (like Telegram's). */
export function AttachStrip({
  visible,
  onPick,
  onClose,
}: {
  visible: boolean;
  onPick: (what: Attach) => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        <View style={styles.grip} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {ITEMS.map((i) => (
            <Pressable
              key={i.key}
              onPress={() => {
                onClose();
                onPick(i.key);
              }}
              style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
              accessibilityLabel={i.label}
            >
              <View style={[styles.icon, { backgroundColor: i.color }]}>
                <Ionicons name={i.icon} size={26} color="#fff" />
              </View>
              <Text style={styles.label}>{i.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Text style={styles.hint}>الملفات حتى {MAX_FILE_TEXT}</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    gap: spacing.sm,
  },
  grip: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: 'center' },
  row: { gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  item: { width: 74, alignItems: 'center', gap: 8 },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.text, fontSize: 13, textAlign: 'center' },
  hint: { color: colors.textFaint, fontSize: 12, textAlign: 'center' },
});
