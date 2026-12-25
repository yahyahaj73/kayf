import { useState } from 'react';
import { FlatList, StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { useConversations } from '@/chat/ChatProvider';
import { ChatRow } from '@/components/chat/ChatRow';
import { ChatSelectionBar } from '@/components/chat/ChatSelectionBar';
import { Screen } from '@/components/Screen';
import { colors, spacing } from '@/theme';

/** «الأرشيف»: silent chats; they stay here, even with new messages, until taken out. */
export default function ArchiveScreen() {
  const { conversations } = useConversations();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const list = (conversations ?? []).filter((c) => c.archived && !c.locked);
  const chosen = list.filter((c) => picked.has(c.peer));
  const toggle = (peer: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(peer)) next.add(peer);
      return next;
    });
  return (
    <Screen>
      {chosen.length > 0 ? <ChatSelectionBar chats={chosen} onDone={() => setPicked(new Set())} /> : null}
      <FlatList
        data={list}
        extraData={picked}
        keyExtractor={(c) => c.peer}
        contentContainerStyle={{ gap: spacing.xs, paddingVertical: spacing.sm }}
        ListHeaderComponent={<Text style={styles.note}>المحادثات هنا صامتة، وتبقى مؤرشفة لين تطلعها.</Text>}
        renderItem={({ item }) => (
          <ChatRow
            chat={item}
            selected={picked.has(item.peer)}
            onPress={() => (chosen.length ? toggle(item.peer) : router.push(`/chat/${item.peer}`))}
            onLongPress={() => toggle(item.peer)}
          />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: spacing.sm },
});
