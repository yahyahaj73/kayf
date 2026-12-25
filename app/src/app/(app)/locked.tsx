import { FlatList, StyleSheet, Text } from 'react-native';
import { router, Stack } from 'expo-router';
import { useConversations } from '@/chat/ChatProvider';
import { ChatRow } from '@/components/chat/ChatRow';
import { LockGate } from '@/components/lock/LockGate';
import { ListRow, Section } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { colors, spacing } from '@/theme';

/** «المحادثات المقفلة 🔒»: opens with the fingerprint / code, locks when closed. */
export default function LockedScreen() {
  const { conversations } = useConversations();
  const list = (conversations ?? []).filter((c) => c.locked && !c.saved);
  return (
    <LockGate>
      <Screen>
        <Stack.Screen options={{ title: 'المحادثات المقفلة' }} />
        <FlatList
          data={list}
          keyExtractor={(c) => c.peer}
          contentContainerStyle={{ gap: spacing.xs, paddingVertical: spacing.sm }}
          ListHeaderComponent={<Text style={styles.note}>لإلغاء القفل: افتح المحادثة ← ⋮ ← إلغاء قفل المحادثة.</Text>}
          ListEmptyComponent={<Text style={styles.note}>ما فيه محادثات مقفلة</Text>}
          ListFooterComponent={
            <Section>
              <ListRow title="تغيير الرمز أو البصمة" icon="keypad" onPress={() => router.push('/lock-settings')} />
            </Section>
          }
          ListFooterComponentStyle={{ marginTop: spacing.lg }}
          renderItem={({ item }) => (
            <ChatRow
              chat={item}
              selected={false}
              onPress={() => router.push(`/chat/${item.peer}`)}
              onLongPress={() => router.push(`/chat/${item.peer}`)}
            />
          )}
        />
      </Screen>
    </LockGate>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: spacing.sm },
});
