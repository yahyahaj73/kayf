import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FriendRequest, socialApi } from '@/api/endpoints';
import { useChatEngine } from '@/chat/ChatProvider';
import { Avatar } from '@/components/Avatar';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { colors, radius, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

export default function RequestsScreen() {
  const engine = useChatEngine();
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const r = await socialApi.requests();
      setIncoming(r.incoming);
      setOutgoing(r.outgoing);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => undefined);
    }, [load]),
  );

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await load();
      void engine?.refreshFriends(); // badge + names right away
    } catch {
      notice('تعذر تنفيذ الإجراء');
    }
  }

  const empty = !refreshing && incoming.length === 0 && outgoing.length === 0;

  return (
    <Screen edges={['bottom']}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.primaryLight} />}
      >
        {empty && <EmptyState icon="mail-open-outline" title="لا توجد طلبات" />}

        {incoming.length > 0 && <Text style={styles.heading}>طلبات واردة</Text>}
        {incoming.map((r) => (
          <View key={r.id} style={styles.card}>
            <Avatar name={r.user.displayName} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{r.user.displayName}</Text>
              <Text style={styles.username}>@{r.user.username}</Text>
            </View>
            <Pressable
              style={[styles.round, { backgroundColor: colors.primary }]}
              onPress={() => act(() => socialApi.accept(r.id))}
              accessibilityLabel="قبول"
            >
              <Ionicons name="checkmark" size={22} color={colors.text} />
            </Pressable>
            <Pressable
              style={[styles.round, { backgroundColor: colors.surfaceRaised }]}
              onPress={() => act(() => socialApi.decline(r.id))}
              accessibilityLabel="رفض"
            >
              <Ionicons name="close" size={22} color={colors.text} />
            </Pressable>
          </View>
        ))}

        {outgoing.length > 0 && <Text style={styles.heading}>طلبات مرسلة</Text>}
        {outgoing.map((r) => (
          <View key={r.id} style={styles.card}>
            <Avatar name={r.user.displayName} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{r.user.displayName}</Text>
              <Text style={styles.username}>بانتظار القبول</Text>
            </View>
            <Pressable onPress={() => act(() => socialApi.cancel(r.id))} hitSlop={8}>
              <Text style={styles.cancel}>إلغاء</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { color: colors.textMuted, fontSize: 14, marginVertical: spacing.sm },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  username: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  cancel: { color: colors.danger, fontSize: 15 },
});
