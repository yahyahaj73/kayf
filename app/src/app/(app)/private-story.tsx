import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Friend, socialApi } from '@/api/endpoints';
import { useChatEngine } from '@/chat/ChatProvider';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { PickRow } from '@/components/stories/PickRow';
import { confirm } from '@/lib/confirm';
import { colors, radius, spacing } from '@/theme';

/** Create / edit a «قصة خاصة»: a name + which friends see it (like Snapchat). */
export default function PrivateStory() {
  const engine = useChatEngine();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = id ? (engine?.privateStories.get(id) ?? null) : null;
  const [name, setName] = useState(existing?.name ?? '');
  const [members, setMembers] = useState<Set<string>>(new Set(existing?.members ?? []));
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    socialApi
      .friends()
      .then((r) => setFriends(r.friends.filter((f) => !f.deleted)))
      .catch(() => setFriends([]));
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (friends ?? []).filter(
      (f) => !needle || f.displayName.toLowerCase().includes(needle) || f.username.toLowerCase().includes(needle),
    );
  }, [friends, q]);

  async function save() {
    if (!engine) return;
    if (!name.trim()) return setError('اكتب اسم القصة');
    if (members.size === 0) return setError('اختر صديق واحد على الأقل');
    setBusy(true);
    try {
      await engine.privateStories.save({ id: existing?.id, name, members: [...members] });
      router.back();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!engine || !existing) return;
    const ok = await confirm(`حذف «${existing.name}»؟`, 'القصص اللي نشرتها فيها تبقى لين تنتهي.', [
      { label: 'حذف', value: 'yes', destructive: true },
    ]);
    if (ok !== 'yes') return;
    await engine.privateStories.remove(existing.id);
    router.back();
  }

  const toggle = (fid: string) =>
    setMembers((s) => {
      const next = new Set(s);
      if (next.has(fid)) next.delete(fid);
      else next.add(fid);
      return next;
    });

  return (
    <Screen edges={['bottom']} padded={false}>
      <Stack.Screen options={{ title: existing ? 'تعديل القصة الخاصة' : 'قصة خاصة جديدة' }} />
      <View style={styles.top}>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={(t) => {
            setName(t);
            setError('');
          }}
          placeholder="اسم القصة (مثلاً: العائلة)"
          placeholderTextColor={colors.textFaint}
          maxLength={40}
        />
        <TextInput
          style={styles.input}
          value={q}
          onChangeText={setQ}
          placeholder="بحث عن صديق"
          placeholderTextColor={colors.textFaint}
        />
        <Text style={styles.count}>اخترت {members.size}</Text>
      </View>
      {friends === null ? (
        <ActivityIndicator color={colors.primaryLight} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(f) => f.id}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.count}>ما فيه أصدقاء</Text>}
          renderItem={({ item }) => (
            <PickRow
              on={members.has(item.id)}
              title={item.displayName}
              leading={<Avatar name={item.displayName} size={40} id={item.id} v={item.avatarV} color={item.color} />}
              onPress={() => {
                toggle(item.id);
                setError('');
              }}
            />
          )}
        />
      )}
      <View style={styles.bottom}>
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Button title="حفظ" icon="checkmark" onPress={() => void save()} loading={busy} />
        {existing && <Button title="حذف القصة الخاصة" variant="danger" onPress={() => void remove()} />}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { padding: spacing.md, gap: spacing.sm },
  input: {
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    textAlign: 'right',
  },
  count: { color: colors.textMuted, textAlign: 'center' },
  bottom: { padding: spacing.md, gap: spacing.sm },
  error: { color: colors.danger, textAlign: 'center' },
});
