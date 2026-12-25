import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Friend, socialApi } from '@/api/endpoints';
import { Avatar } from '@/components/Avatar';
import { EmptyState } from '@/components/EmptyState';
import { ListRow, Section } from '@/components/ListRow';
import { RoundButton } from '@/components/RoundButton';
import { Screen } from '@/components/Screen';
import { TabTitle } from '@/components/TabTitle';
import { alignRight, colors, radius, spacing } from '@/theme';

/** Friends: open a chat or a profile, manage requests. Blocking and
 * unfriending live in the chat's ⋮ menu and on the profile. */
export default function FriendsScreen() {
  const [friends, setFriends] = useState<Friend[]>([]);
  const [incoming, setIncoming] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [f, r] = await Promise.all([socialApi.friends(), socialApi.requests()]);
      setFriends(f.friends);
      setIncoming(r.incoming.length);
    } catch {
      /* shown as empty; pull to retry */
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <Screen edges={['top']}>
      <TabTitle title="الأصدقاء">
        <RoundButton icon="person-add" label="إضافة صديق" onPress={() => router.push('/search')} />
      </TabTitle>
      <View style={{ height: spacing.md }} />
      <Section>
        <ListRow title="طلبات الصداقة" icon="mail-unread" badge={incoming} onPress={() => router.push('/requests')} />
      </Section>
      <FlatList
        data={friends}
        keyExtractor={(u) => u.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.primaryLight} />}
        contentContainerStyle={{ flexGrow: 1, gap: spacing.sm }}
        ListEmptyComponent={
          refreshing ? undefined : (
            <EmptyState icon="people-outline" title="ما عندك أصدقاء بعد" text="اضغط 👤+ وابحث باسم المستخدم" />
          )
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() => router.push(`/friend/${item.id}`)}
            accessibilityHint="فتح الملف الشخصي"
          >
            <Avatar name={item.displayName} id={item.id} v={item.avatarV} color={item.color} />
            {/* Name only (or the name I gave them); the username is on their profile. */}
            <Text style={[styles.name, { flex: 1 }]}>{item.displayName}</Text>
            <Pressable hitSlop={10} onPress={() => router.push(`/chat/${item.id}`)} accessibilityLabel="مراسلة">
              <Ionicons name="chatbubble-ellipses" size={22} color={colors.primaryLight} />
            </Pressable>
          </Pressable>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  name: { color: colors.text, fontSize: 16, fontWeight: '600', textAlign: alignRight },
});
