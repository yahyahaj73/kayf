import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FriendRequest, socialApi } from '@/api/endpoints';
import { useChatEngine, usePendingRequests } from '@/chat/ChatProvider';
import { VerifiedName } from '@/components/VerifiedName';
import { Avatar } from '@/components/Avatar';
import { notice } from '@/lib/confirm';
import { colors, radius, spacing } from '@/theme';

/** Under the search: «أضافوني» (accept / refuse) and who I added, still waiting. */
export function FriendRequests({ version }: { /** Changes when a request was sent here. */ version: number }) {
  const engine = useChatEngine();
  const waiting = usePendingRequests();
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);

  const load = useCallback(async () => {
    const r = await socialApi.requests();
    setIncoming(r.incoming);
    setOutgoing(r.outgoing);
    setLoaded(true);
  }, []);

  // On opening, and live: a request came, was accepted or taken back.
  useFocusEffect(
    useCallback(() => {
      load().catch(() => undefined);
    }, [load]),
  );
  useEffect(() => {
    load().catch(() => undefined);
  }, [load, waiting, version]);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await load();
      void engine?.refreshFriends(); // badge + names right away
    } catch {
      notice('تعذر تنفيذ الإجراء');
    }
  }

  return (
    <View>
      <Text style={styles.heading}>أضافوني{incoming.length ? ` (${incoming.length})` : ''}</Text>
      {loaded && !incoming.length ? <Text style={styles.none}>ما فيه طلبات جديدة</Text> : null}
      {incoming.map((r) => (
        <View key={r.id} style={styles.card}>
          <Avatar name={r.user.displayName} id={r.user.id} v={r.user.avatarV} color={r.user.color} />
          <View style={{ flex: 1 }}>
            <VerifiedName name={r.user.displayName} badge={r.user.badge} style={styles.name} />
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

      {outgoing.length > 0 && <Text style={styles.heading}>أضفتهم</Text>}
      {outgoing.map((r) => (
        <View key={r.id} style={styles.card}>
          <Avatar name={r.user.displayName} id={r.user.id} v={r.user.avatarV} color={r.user.color} />
          <View style={{ flex: 1 }}>
            <VerifiedName name={r.user.displayName} badge={r.user.badge} style={styles.name} />
            <Text style={styles.username}>بانتظار القبول</Text>
          </View>
          <Pressable onPress={() => act(() => socialApi.cancel(r.id))} hitSlop={8}>
            <Text style={styles.cancel}>إلغاء</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { color: colors.text, fontSize: 17, fontWeight: '700', marginTop: spacing.md, marginBottom: spacing.sm },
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
  none: { color: colors.textFaint, fontSize: 15 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  cancel: { color: colors.danger, fontSize: 15 },
});
