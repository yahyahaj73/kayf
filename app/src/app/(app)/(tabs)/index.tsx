import { ElsewhereBanner } from '@/components/chat/ElsewhereBanner';
import { StoriesBar } from '@/components/stories/StoriesBar';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useConversations, usePendingRequests } from '@/chat/ChatProvider';
import { ChatRow } from '@/components/chat/ChatRow';
import { ChatSelectionBar } from '@/components/chat/ChatSelectionBar';
import { Button } from '@/components/Button';
import { GlowBackdrop } from '@/components/chat/GlowBackdrop';
import { RoundButton } from '@/components/RoundButton';
import { Screen } from '@/components/Screen';
import { TabTitle } from '@/components/TabTitle';
import { PushBanner } from '@/components/chat/PushBanner';
import { colors, font, radius, spacing } from '@/theme';

/** Conversation list (decrypted on this phone only). */
export default function ChatsScreen() {
  const { engine, conversations, loading } = useConversations();
  // New friend requests (live): the red number on 👤+.
  const requests = usePendingRequests();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    // Locked chats are only in their own list, not even found by name.
    const all = (conversations ?? []).filter((c) => !c.locked || c.saved);
    // Searching finds archived chats too.
    return term
      ? all.filter((c) => c.name.toLowerCase().includes(term) || c.username.toLowerCase().includes(term))
      : all.filter((c) => !c.archived);
  }, [conversations, q]);

  const toggle = (peer: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(peer)) next.add(peer);
      return next;
    });
  // Only chats still in this list (one may have been archived on another phone).
  const chosen = list.filter((c) => picked.has(c.peer));
  const archived = (conversations ?? []).filter((c) => c.archived && !c.locked);
  const locked = (conversations ?? []).filter((c) => c.locked && !c.saved);

  const empty = !loading && !(conversations ?? []).some((c) => !c.saved || c.lastAt);

  return (
    <Screen edges={['top']}>
      {chosen.length > 0 ? (
        <ChatSelectionBar chats={chosen} onDone={() => setPicked(new Set())} />
      ) : (
        <TabTitle title="المحادثات">
          <RoundButton icon="person-add" label="إضافة صديق" badge={requests} onPress={() => router.push('/search')} />
        </TabTitle>
      )}

      <View style={styles.search}>
        <Ionicons name="search" size={20} color={colors.textMuted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="البحث في المحادثات..."
          placeholderTextColor={colors.textFaint}
          style={styles.searchInput}
        />
      </View>

      <StoriesBar />

      <ElsewhereBanner />
      <PushBanner />

      {engine?.unavailable ? (
        <Text style={styles.warn}>التشفير غير متاح على هذا الجهاز ({engine.unavailable}).</Text>
      ) : null}

      {empty ? (
        <View style={styles.empty}>
          <GlowBackdrop />
          <View style={styles.bubbles}>
            <Ionicons name="chatbubble" size={92} color={colors.primary} style={styles.bubbleBack} />
            <Ionicons name="chatbubble-ellipses" size={110} color={colors.primaryLight} />
          </View>
          <Text style={styles.emptyTitle}>لا توجد محادثات بعد</Text>
          <Text style={styles.emptyText}>أضف أصدقاءك لبدء المحادثة معهم.</Text>
          <Button title="إضافة أصدقاء" icon="person-add" onPress={() => router.push('/search')} style={styles.cta} />
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(c) => c.peer}
          extraData={picked}
          ListHeaderComponent={
            q.trim() ? undefined : (
              <>
                {locked.length ? (
                  <Pressable
                    style={styles.archive}
                    onPress={() => router.push('/locked')}
                    accessibilityRole="button"
                    accessibilityLabel={`المحادثات المقفلة، ${locked.length}`}
                  >
                    <View style={styles.archiveIcon}>
                      <Ionicons name="lock-closed" size={24} color={colors.textMuted} />
                    </View>
                    <Text style={styles.archiveText}>المحادثات المقفلة ({locked.length})</Text>
                    {locked.some((c) => c.unread) ? <View style={styles.dot} /> : null}
                  </Pressable>
                ) : null}
                {archived.length ? (
                  <Pressable
                    style={styles.archive}
                    onPress={() => router.push('/archive')}
                    accessibilityRole="button"
                    accessibilityLabel={`الأرشيف، ${archived.length}`}
                  >
                    <View style={styles.archiveIcon}>
                      <Ionicons name="archive" size={24} color={colors.textMuted} />
                    </View>
                    <Text style={styles.archiveText}>الأرشيف ({archived.length})</Text>
                  </Pressable>
                ) : null}
              </>
            )
          }
          contentContainerStyle={{ gap: spacing.xs, paddingBottom: spacing.lg }}
          renderItem={({ item }) => (
            <ChatRow
              chat={item}
              selected={picked.has(item.peer)}
              onPress={() => (chosen.length ? toggle(item.peer) : router.push(`/chat/${item.peer}`))}
              onLongPress={() => toggle(item.peer)}
            />
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginVertical: spacing.md,
    paddingHorizontal: spacing.md,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    textAlign: 'right',
  },
  warn: { color: colors.warning, fontSize: 13, marginBottom: spacing.sm },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  bubbles: {
    width: 180,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  bubbleBack: { position: 'absolute', end: 18, bottom: 8, opacity: 0.6 },
  emptyTitle: { ...font.title, color: colors.text, fontSize: 22 },
  emptyText: { ...font.body, color: colors.textMuted, textAlign: 'center' },
  cta: { marginTop: spacing.md, minWidth: 220 },
  archive: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm },
  archiveIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  archiveText: { color: colors.textMuted, fontSize: 16, fontWeight: '700' },
});
