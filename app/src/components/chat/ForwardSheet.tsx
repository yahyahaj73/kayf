import { ComponentProps, useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Friend, socialApi } from '@/api/endpoints';
import { useChatEngine } from '@/chat/ChatProvider';
import { SAVED_NAME } from '@/chat/kinds';
import { Avatar } from '@/components/Avatar';
import { VerifiedName } from '@/components/VerifiedName';
import { SavedAvatar } from '@/components/SavedAvatar';
import { Button } from '@/components/Button';
import { alignRight, colors, radius, spacing } from '@/theme';

/**
 * «تحويل»: pick one or more friends. The message is sent to each of them as a
 * new message marked «مُحوَّلة». `saved`: «الرسائل المحفوظة» comes first.
 */
export function ForwardSheet({
  visible,
  onSend,
  onClose,
  title = 'تحويل إلى',
  action = 'إرسال',
  saved,
  extra,
}: {
  visible: boolean;
  title?: string;
  action?: string;
  saved?: boolean;
  /** Another choice over the friends. */
  extra?: { label: string; icon: ComponentProps<typeof Ionicons>['name']; onPress: () => void };
  onSend: (friendIds: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const me = useChatEngine()?.userId;
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setChosen(new Set());
    socialApi
      .friends()
      .then((r) => setFriends(r.friends))
      .catch(() => setFriends([]));
  }, [visible]);

  const toggle = (id: string) =>
    setChosen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function send() {
    setSending(true);
    try {
      await onSend([...chosen]);
      onClose();
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        <Text style={styles.title}>{title}</Text>
        {extra ? (
          <Pressable
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}
            onPress={extra.onPress}
            accessibilityRole="button"
          >
            <View style={styles.extra}>
              <Ionicons name={extra.icon} size={20} color="#fff" />
            </View>
            <Text style={styles.name}>{extra.label}</Text>
          </Pressable>
        ) : null}
        <FlatList
          ListHeaderComponent={
            saved && me ? (
              <Pressable
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}
                onPress={() => toggle(me)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: chosen.has(me) }}
                accessibilityLabel={SAVED_NAME}
              >
                <SavedAvatar size={40} />
                <Text style={styles.name}>{SAVED_NAME}</Text>
                <Ionicons
                  name={chosen.has(me) ? 'checkmark-circle' : 'ellipse-outline'}
                  size={26}
                  color={chosen.has(me) ? colors.primaryLight : colors.textFaint}
                />
              </Pressable>
            ) : undefined
          }
          data={friends ?? []}
          keyExtractor={(f) => f.id}
          style={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>{friends === null ? '…' : 'ما عندك أصدقاء بعد'}</Text>}
          renderItem={({ item }) => {
            const on = chosen.has(item.id);
            return (
              <Pressable
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}
                onPress={() => toggle(item.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={item.displayName}
              >
                <Avatar name={item.displayName} size={40} id={item.id} v={item.avatarV} color={item.color} />
                <VerifiedName
                  name={item.displayName}
                  badge={item.badge}
                  style={styles.name}
                  containerStyle={{ flex: 1 }}
                />
                <Ionicons
                  name={on ? 'checkmark-circle' : 'ellipse-outline'}
                  size={26}
                  color={on ? colors.primaryLight : colors.textFaint}
                />
              </Pressable>
            );
          }}
        />
        <Button
          title={chosen.size > 1 ? `${action} (${chosen.size})` : action}
          icon="arrow-redo"
          onPress={send}
          loading={sending}
          disabled={chosen.size === 0}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    maxHeight: '75%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
  },
  name: { flex: 1, color: colors.text, fontSize: 16, textAlign: alignRight },
  extra: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { color: colors.textMuted, textAlign: 'center', padding: spacing.lg },
});
