import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { PublicUser, socialApi } from '@/api/endpoints';
import { Avatar } from '@/components/Avatar';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { colors, radius, spacing } from '@/theme';

export default function BlockedScreen() {
  const [users, setUsers] = useState<PublicUser[] | null>(null);

  const load = useCallback(() => {
    socialApi
      .blocked()
      .then((r) => setUsers(r.users))
      .catch(() => setUsers([]));
  }, []);

  useFocusEffect(load);

  return (
    <Screen edges={['bottom']}>
      <FlatList
        data={users ?? []}
        keyExtractor={(u) => u.id}
        contentContainerStyle={{ flexGrow: 1, gap: spacing.sm }}
        ListEmptyComponent={users ? <EmptyState icon="ban-outline" title="ما حظرت أحد" /> : undefined}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Avatar name={item.displayName} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{item.displayName}</Text>
              <Text style={styles.username}>@{item.username}</Text>
            </View>
            <Pressable onPress={() => socialApi.unblock(item.id).then(load)} hitSlop={8}>
              <Text style={styles.action}>إلغاء الحظر</Text>
            </Pressable>
          </View>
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
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  username: { color: colors.textMuted, fontSize: 13, marginTop: 2, writingDirection: 'ltr' },
  action: { color: colors.primaryLight, fontSize: 15, fontWeight: '600' },
});
