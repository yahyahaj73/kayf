import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '@/api/client';
import { Friend, socialApi } from '@/api/endpoints';
import { peekOutgoing, setOutgoing } from '@/camera/outgoing';
import { useChatEngine, usePrivateStories } from '@/chat/ChatProvider';
import { STORY_HOURS } from '@/chat/engine/stories';
import { Avatar } from '@/components/Avatar';
import { PickIcon, PickRow } from '@/components/stories/PickRow';
import { errorMessage } from '@/i18n/errors';
import { alignRight, colors, radius, spacing } from '@/theme';

type Item =
  | { type: 'story' }
  | { type: 'list'; id: string; name: string; members: string[] }
  | { type: 'newList' }
  | { type: 'friend'; f: Friend };

/**
 * «إرسال إلى…» after taking a photo / video, like Snapchat: search, «قصتي · كل
 * الأصدقاء», the saved private stories (one tap), then friends ranked by how
 * much I message them. Several at once; each friend gets their own encrypted copy.
 */
export default function SendTo() {
  const engine = useChatEngine();
  const lists = usePrivateStories();
  const [out] = useState(() => peekOutgoing());
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [rank, setRank] = useState<Map<string, number>>(new Map());
  const [q, setQ] = useState('');
  const [story, setStory] = useState(false);
  const [listIds, setListIds] = useState<Set<string>>(new Set());
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [hours, setHours] = useState<(typeof STORY_HOURS)[number]>(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sent = useRef(0);

  useEffect(() => {
    socialApi
      .friends()
      .then((r) => setFriends(r.friends.filter((f) => !f.deleted)))
      .catch(() => setFriends([]));
    void engine?.conversations().then((cs) => {
      // Most messages first; recent chats break ties.
      const sorted = [...cs].sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || b.lastAt - a.lastAt);
      setRank(new Map(sorted.map((c, i) => [c.peer, i])));
    });
  }, [engine]);

  const sections = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const match = (s: string) => !needle || s.toLowerCase().includes(needle);
    const people = (friends ?? [])
      .filter((f) => match(f.displayName) || match(f.username))
      .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.displayName.localeCompare(b.displayName));
    const targets: Item[] = [
      ...(match('قصتي كل الأصدقاء') ? [{ type: 'story' } as const] : []),
      ...lists.filter((l) => match(l.name)).map((l) => ({ type: 'list' as const, ...l })),
      ...(needle ? [] : [{ type: 'newList' } as const]),
    ];
    return [
      { key: 'post', title: 'النشر إلى…', data: targets },
      { key: 'friends', title: 'الأصدقاء', data: people.map((f) => ({ type: 'friend' as const, f })) },
    ].filter((s) => s.data.length > 0);
  }, [q, friends, rank, lists]);

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const anyStory = story || listIds.size > 0;
  const chosenNames = [
    ...(story ? ['قصتي'] : []),
    ...lists.filter((l) => listIds.has(l.id)).map((l) => l.name),
    ...(friends ?? []).filter((f) => ids.has(f.id)).map((f) => f.displayName),
  ];

  async function send() {
    if (!engine || !out || !friends) return;
    setBusy(true);
    setError('');
    try {
      const friendIds = new Set(friends.map((f) => f.id));
      // «قصتي» = every friend; private stories = their members who are still friends.
      const audience = !anyStory
        ? []
        : story
          ? [...friendIds]
          : [...new Set(lists.filter((l) => listIds.has(l.id)).flatMap((l) => l.members))].filter((id) =>
              friendIds.has(id),
            );
      // One file after the other, in the order they were taken.
      while (sent.current < out.files.length) {
        const picked = await out.files[sent.current]!();
        if (audience.length) await engine.stories.post({ picked }, audience, hours);
        for (const id of ids) await engine.sendFile(id, picked, out.once);
        sent.current += 1; // after an error, «إرسال» goes on from here
      }
      out.done?.();
      setOutgoing(null);
      router.back();
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setBusy(false);
    }
  }

  if (!out) {
    return (
      <SafeAreaView style={[styles.root, styles.center]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text style={styles.muted}>ما فيه شي للإرسال</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.head}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="رجوع">
          <Ionicons name="arrow-forward" size={26} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>
          {out.once
            ? 'إرسال لمرة واحدة إلى…'
            : out.files.length > 1
              ? `إرسال ${out.files.length} لقطات إلى…`
              : 'إرسال إلى…'}
        </Text>
      </View>
      <View style={styles.search}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={q}
          onChangeText={setQ}
          placeholder="بحث"
          placeholderTextColor={colors.textFaint}
        />
      </View>
      {friends === null ? (
        <ActivityIndicator color={colors.primaryLight} style={{ marginTop: spacing.xl }} />
      ) : (
        <SectionList<Item>
          sections={sections}
          keyExtractor={(it) => (it.type === 'friend' ? it.f.id : it.type === 'list' ? `l-${it.id}` : it.type)}
          renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: spacing.xl }}
          ListEmptyComponent={<Text style={styles.muted}>ما فيه نتائج</Text>}
          renderItem={({ item }) => {
            if (item.type === 'story')
              return (
                <PickRow
                  on={story}
                  title="قصتي · كل الأصدقاء"
                  leading={<PickIcon name="add-circle" />}
                  onPress={() => setStory(!story)}
                />
              );
            if (item.type === 'list')
              return (
                <PickRow
                  on={listIds.has(item.id)}
                  title={item.name}
                  subtitle={`قصة خاصة · ${item.members.length} أصدقاء`}
                  leading={<PickIcon name="lock-closed" bg="#E0457B" />}
                  trailing={
                    <Pressable
                      onPress={() => router.push({ pathname: '/private-story', params: { id: item.id } })}
                      hitSlop={10}
                      accessibilityLabel={`تعديل ${item.name}`}
                    >
                      <Ionicons name="create-outline" size={22} color={colors.textMuted} />
                    </Pressable>
                  }
                  onPress={() => setListIds(toggle(listIds, item.id))}
                />
              );
            if (item.type === 'newList')
              return (
                <Pressable
                  style={styles.newList}
                  onPress={() => router.push('/private-story')}
                  accessibilityLabel="قصة خاصة جديدة"
                >
                  <PickIcon name="add" bg={colors.surfaceRaised} />
                  <Text style={styles.newListText}>قصة خاصة جديدة</Text>
                </Pressable>
              );
            const f = item.f;
            return (
              <PickRow
                on={ids.has(f.id)}
                title={f.displayName}
                leading={<Avatar name={f.displayName} size={40} id={f.id} v={f.avatarV} color={f.color} />}
                onPress={() => setIds(toggle(ids, f.id))}
              />
            );
          }}
        />
      )}
      {anyStory && (
        <View style={styles.hours}>
          <Text style={styles.muted}>مدة القصة</Text>
          {STORY_HOURS.map((h) => (
            <Pressable
              key={h}
              style={[styles.chip, hours === h && styles.chipOn]}
              onPress={() => setHours(h)}
              accessibilityLabel={`${h} ساعة`}
            >
              <Text style={styles.chipText}>{h} ساعة</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!error && <Text style={styles.error}>{error}</Text>}
      {chosenNames.length > 0 && (
        <View style={styles.bar}>
          <Text style={styles.names} numberOfLines={1}>
            {chosenNames.join('، ')}
          </Text>
          <Pressable
            style={[styles.send, busy && { opacity: 0.6 }]}
            onPress={() => void send()}
            disabled={busy}
            accessibilityLabel="إرسال"
          >
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Ionicons name="send" size={22} color="#fff" style={{ transform: [{ scaleX: -1 }] }} />
            )}
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  title: { color: colors.text, fontSize: 20, fontWeight: '700' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 16, paddingVertical: 10, textAlign: 'right' },
  section: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xs,
  },
  newList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    paddingVertical: spacing.sm,
  },
  newListText: { color: colors.primaryLight, fontSize: 16, fontWeight: '600' },
  muted: { color: colors.textMuted, textAlign: 'center', padding: spacing.sm },
  hours: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: colors.text, fontSize: 13 },
  error: { color: colors.danger, textAlign: 'center', padding: spacing.sm },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
  },
  names: { flex: 1, color: colors.text, fontSize: 15, textAlign: alignRight },
  send: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
