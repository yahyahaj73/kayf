import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Friend, socialApi } from '@/api/endpoints';
import { GROUP_MAX, GroupEnd } from '@/calls/group';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { colors, radius, spacing } from '@/theme';

export const GROUP_ERROR: Partial<Record<GroupEnd, string>> = {
  off: 'المكالمات الجماعية غير مفعّلة بعد',
  paused: 'المكالمات غير متاحة حالياً',
  full: `المكالمة تكفي ${GROUP_MAX} أشخاص`,
  privacy: 'لا يمكنك الاتصال بهذا الحساب بسبب إعدادات الخصوصية',
  failed: 'تعذّر الاتصال، حاول مرة ثانية',
};

/** ➕: pick friends to ring into the call (up to 8 people altogether). */
export function AddPeople({
  visible,
  inside,
  onAdd,
  onClose,
}: {
  visible: boolean;
  /** Already in the call or ringing. */
  inside: string[];
  onAdd: (ids: string[]) => Promise<void>;
  onClose: () => void;
}) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setChosen([]);
    setError(null);
    socialApi
      .friends()
      .then((r) => setFriends(r.friends))
      .catch(() => setFriends([]));
  }, [visible]);

  const list = (friends ?? []).filter((f) => !inside.includes(f.id));
  // `inside` doesn't count me.
  const room = GROUP_MAX - 1 - inside.length;

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await onAdd(chosen);
      onClose();
    } catch (e) {
      const code = e instanceof Error ? (e.message as GroupEnd) : 'failed';
      setError(GROUP_ERROR[code] ?? GROUP_ERROR.failed!);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        <Text style={styles.title}>إضافة إلى المكالمة</Text>
        <FlatList
          style={styles.list}
          data={list}
          keyExtractor={(f) => f.id}
          ListEmptyComponent={friends ? <Text style={styles.empty}>ما فيه أصدقاء ثانين تضيفهم</Text> : undefined}
          renderItem={({ item }) => {
            const on = chosen.includes(item.id);
            const full = !on && chosen.length >= room;
            return (
              <Pressable
                style={[styles.row, full && { opacity: 0.4 }]}
                disabled={full}
                onPress={() => setChosen(on ? chosen.filter((x) => x !== item.id) : [...chosen, item.id])}
                accessibilityRole="checkbox"
                accessibilityLabel={item.displayName}
                accessibilityState={{ checked: on }}
              >
                <Avatar name={item.displayName} size={40} id={item.id} v={item.avatarV} color={item.color} />
                <Text style={styles.name} numberOfLines={1}>
                  {item.displayName}
                </Text>
                <Ionicons
                  name={on ? 'checkmark-circle' : 'ellipse-outline'}
                  size={24}
                  color={on ? colors.primaryLight : colors.textMuted}
                />
              </Pressable>
            );
          }}
        />
        <FormError message={error} />
        <Button title="اتصال" icon="call" onPress={() => void add()} loading={busy} disabled={!chosen.length} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    marginTop: 'auto',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.md,
    maxHeight: '70%',
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  list: { flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  name: { flex: 1, color: colors.text, fontSize: 16 },
  empty: { color: colors.textMuted, textAlign: 'center', padding: spacing.lg },
});
