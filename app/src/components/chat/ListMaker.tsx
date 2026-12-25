import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Button } from '@/components/Button';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { colors, radius, spacing } from '@/theme';

const MAX = 50;

/** «قائمة مهام» new: a title and its lines (a new line opens under the last one). */
export function ListMaker({
  visible,
  onClose,
  onSend,
}: {
  visible: boolean;
  onClose: () => void;
  onSend: (title: string, items: string[]) => void;
}) {
  const keyboard = useKeyboardInset();
  const [title, setTitle] = useState('');
  const [items, setItems] = useState(['']);
  useEffect(() => {
    if (visible) {
      setTitle('');
      setItems(['']);
    }
  }, [visible]);

  const change = (i: number, text: string) =>
    setItems((list) => {
      const next = list.map((x, n) => (n === i ? text : x));
      if (text && i === list.length - 1 && list.length < MAX) next.push('');
      return next;
    });
  const ready = items.map((i) => i.trim()).filter(Boolean);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { marginBottom: keyboard }]}>
        <Text style={styles.head}>قائمة مهام</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="العنوان، مثل: أغراض السوق"
          placeholderTextColor={colors.textFaint}
          maxLength={100}
          style={[styles.input, styles.title]}
          accessibilityLabel="عنوان القائمة"
        />
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 6 }}>
          {items.map((t, i) => (
            <View key={i} style={styles.row}>
              <Ionicons name="ellipse-outline" size={20} color={colors.textMuted} />
              <TextInput
                value={t}
                onChangeText={(x) => change(i, x)}
                placeholder={i === 0 ? 'المهمة الأولى' : 'مهمة جديدة'}
                placeholderTextColor={colors.textFaint}
                maxLength={200}
                style={[styles.input, { flex: 1 }]}
                accessibilityLabel={`المهمة ${i + 1}`}
              />
            </View>
          ))}
        </ScrollView>
        <Button
          title="إرسال"
          icon="send"
          disabled={!title.trim() || !ready.length}
          onPress={() => {
            onSend(title.trim(), ready);
            onClose();
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  head: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  title: { fontWeight: '700' },
  input: {
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    textAlign: 'right',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
