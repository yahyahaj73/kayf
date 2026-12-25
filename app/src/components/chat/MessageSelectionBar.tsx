import { ComponentProps, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine } from '@/chat/ChatProvider';
import type { ChatMessage } from '@/chat/engine';
import { alignRight, colors, radius, spacing } from '@/theme';

/** Instead of the header while messages are selected: ✕ · how many · copy · forward · delete. */
export function MessageSelectionBar({
  messages,
  onClose,
  onCopy,
  onForward,
  onDelete,
}: {
  messages: ChatMessage[];
  onClose: () => void;
  onCopy: () => void;
  onForward: () => void;
  onDelete: () => void;
}) {
  const engine = useChatEngine();
  const canCopy = messages.some((m) => m.text && m.kind !== 'file') && !engine?.chatSettings(messages[0]!.peer).noShare;
  const canForward = messages.every((m) => engine?.canForward(m));
  const button = (icon: ComponentProps<typeof Ionicons>['name'], label: string, onPress: () => void, on = true) => (
    <Pressable
      onPress={onPress}
      disabled={!on}
      hitSlop={6}
      style={[styles.btn, !on && { opacity: 0.3 }]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !on }}
    >
      <Ionicons name={icon} size={24} color={colors.text} />
    </Pressable>
  );
  return (
    <View style={styles.bar}>
      {button('close', 'إلغاء التحديد', onClose)}
      <Text style={styles.count}>{messages.length}</Text>
      {button('copy-outline', 'نسخ', onCopy, canCopy)}
      {button('arrow-redo-outline', 'تحويل', onForward, canForward)}
      {button('trash-outline', 'حذف', onDelete)}
    </View>
  );
}

/** «حذف 3 رسائل؟» + ☐ «حذف من عند X أيضاً» (my own messages only). */
export function DeleteMessages({
  messages,
  name,
  onClose,
  onDelete,
}: {
  /** Null = closed. */
  messages: ChatMessage[] | null;
  name: string;
  onClose: () => void;
  onDelete: (both: boolean) => void;
}) {
  const engine = useChatEngine();
  const [both, setBoth] = useState(false);
  const list = messages ?? [];
  const mine = list.filter((m) => engine?.canDeleteForEveryone(m)).length;
  const close = () => {
    setBoth(false);
    onClose();
  };
  return (
    <Modal visible={!!messages} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="إغلاق" />
      <View style={styles.center} pointerEvents="box-none">
        <View style={styles.dialog}>
          <Text style={styles.title}>
            {list.length === 1 ? 'حذف الرسالة؟' : list.length === 2 ? 'حذف رسالتين؟' : `حذف ${list.length} رسائل؟`}
          </Text>
          {mine ? (
            <Pressable
              style={styles.tick}
              onPress={() => setBoth(!both)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: both }}
              accessibilityLabel={`حذف من عند ${name} أيضاً`}
            >
              <Ionicons
                name={both ? 'checkbox' : 'square-outline'}
                size={24}
                color={both ? colors.primaryLight : colors.textMuted}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.tickText}>{`حذف من عند ${name} أيضاً`}</Text>
                {mine < list.length ? <Text style={styles.hint}>رسائلك أنت بس تنحذف من عنده.</Text> : null}
              </View>
            </Pressable>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              onPress={() => {
                onDelete(both);
                setBoth(false);
              }}
              style={styles.action}
              accessibilityRole="button"
            >
              <Text style={[styles.actionText, { color: colors.danger }]}>حذف</Text>
            </Pressable>
            <Pressable onPress={close} style={styles.action} accessibilityRole="button">
              <Text style={styles.actionText}>إلغاء</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 57,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  btn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '800', textAlign: alignRight },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)' },
  center: { flex: 1, justifyContent: 'center', padding: spacing.lg },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  title: { color: colors.text, fontSize: 19, fontWeight: '800', textAlign: alignRight },
  tick: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.xs },
  tickText: { color: colors.text, fontSize: 16, textAlign: alignRight },
  hint: { color: colors.textMuted, fontSize: 13, textAlign: alignRight, marginTop: 2 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md },
  action: { paddingVertical: spacing.sm, paddingHorizontal: spacing.sm },
  actionText: { color: colors.primaryLight, fontSize: 16, fontWeight: '700' },
});
