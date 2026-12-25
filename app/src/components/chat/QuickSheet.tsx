import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuickReplies } from '@/chat/ChatProvider';
import { notice } from '@/lib/confirm';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { alignRight, colors, radius, spacing } from '@/theme';

const MAX = 50;

/** «الردود السريعة»: tap one to send it; add and remove them here. */
export function QuickSheet({
  visible,
  onClose,
  onSend,
}: {
  visible: boolean;
  onClose: () => void;
  onSend: (text: string) => void;
}) {
  const quick = useQuickReplies();
  const keyboard = useKeyboardInset();
  const [text, setText] = useState('');
  const list = quick?.list ?? [];
  const save = (next: string[]) =>
    quick
      ?.save(next)
      .then(() => true)
      .catch(() => {
        notice('ما انحفظ', 'تأكد من الإنترنت وحاول مرة ثانية');
        return false;
      }) ?? Promise.resolve(false);

  async function add() {
    const t = text.trim();
    if (!t || list.length >= MAX) return;
    if (await save([t, ...list.filter((x) => x !== t)])) setText('');
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { marginBottom: keyboard }]}>
        <Text style={styles.head}>الردود السريعة</Text>
        <View style={styles.row}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="رد جديد، مثل: أنا بالطريق"
            placeholderTextColor={colors.textFaint}
            maxLength={1000}
            style={styles.input}
            onSubmitEditing={add}
            accessibilityLabel="رد سريع جديد"
          />
          <Pressable
            onPress={add}
            disabled={!text.trim()}
            style={[styles.add, !text.trim() && { opacity: 0.4 }]}
            accessibilityRole="button"
            accessibilityLabel="حفظ الرد"
          >
            <Ionicons name="add" size={26} color="#fff" />
          </Pressable>
        </View>
        <FlatList
          data={list}
          keyExtractor={(t) => t}
          keyboardShouldPersistTaps="handled"
          style={{ maxHeight: 320 }}
          ListEmptyComponent={<Text style={styles.empty}>اكتب جملة ترسلها كثير، وبعدها ترسلها بضغطة.</Text>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Pressable
                onPress={() => {
                  onSend(item);
                  onClose();
                }}
                style={({ pressed }) => [styles.reply, pressed && { opacity: 0.6 }]}
                accessibilityRole="button"
                accessibilityLabel={`إرسال: ${item}`}
              >
                <Text style={styles.text} numberOfLines={3}>
                  {item}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void save(list.filter((x) => x !== item))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="حذف الرد"
              >
                <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
              </Pressable>
            </View>
          )}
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
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  head: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    textAlign: 'right',
  },
  add: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reply: { flex: 1, paddingVertical: 12 },
  text: { color: colors.text, fontSize: 16, textAlign: alignRight },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', padding: spacing.lg },
});
