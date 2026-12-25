import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine } from '@/chat/ChatProvider';
import type { ChatMessage } from '@/chat/engine';
import { notice } from '@/lib/confirm';
import { alignRight, colors, spacing } from '@/theme';

/** «قائمة المهام»: both of us tick lines and add new ones. */
export function ListCard({ m, onLongPress }: { m: ChatMessage; onLongPress?: () => void }) {
  const engine = useChatEngine();
  const [adding, setAdding] = useState<string | null>(null);
  const list = m.list!;
  const done = list.items.filter((i) => i.done).length;
  const can = !!m.sid && !engine?.friend(m.peer)?.deleted;
  const change = (c: { item: string; done: boolean } | { add: string }) =>
    void engine?.changeList(m.peer, m.id, c).catch(() => notice('ما انحفظ', 'تأكد من الإنترنت وحاول مرة ثانية'));

  return (
    <View style={{ minWidth: 230, gap: 2 }}>
      <Text style={styles.title}>{list.title}</Text>
      <Text style={styles.count}>{`${done} من ${list.items.length}`}</Text>
      {list.items.map((i) => (
        <Pressable
          key={i.id}
          onPress={() => change({ item: i.id, done: !i.done })}
          onLongPress={onLongPress}
          disabled={!can}
          style={styles.row}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: i.done }}
          accessibilityLabel={i.text}
        >
          <Ionicons
            name={i.done ? 'checkmark-circle' : 'ellipse-outline'}
            size={24}
            color={i.done ? '#69F0AE' : 'rgba(255,255,255,0.7)'}
          />
          <Text style={[styles.text, i.done && styles.done]}>{i.text}</Text>
        </Pressable>
      ))}
      {!can ? null : adding === null ? (
        <Pressable onPress={() => setAdding('')} style={styles.row} accessibilityRole="button">
          <Ionicons name="add" size={24} color="#D8C8FF" />
          <Text style={[styles.text, { color: '#D8C8FF' }]}>إضافة مهمة</Text>
        </Pressable>
      ) : (
        <TextInput
          autoFocus
          value={adding}
          onChangeText={setAdding}
          maxLength={200}
          placeholder="المهمة، ثم تم"
          placeholderTextColor="rgba(255,255,255,0.5)"
          style={styles.input}
          submitBehavior="submit"
          onSubmitEditing={() => {
            const t = adding.trim();
            if (t) change({ add: t });
            setAdding(null);
          }}
          onBlur={() => setAdding(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: 17, fontWeight: '800', textAlign: alignRight },
  count: { color: 'rgba(255,255,255,0.65)', fontSize: 12, textAlign: alignRight, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6 },
  text: { color: colors.text, fontSize: 16, flexShrink: 1, textAlign: alignRight },
  done: { textDecorationLine: 'line-through', color: 'rgba(255,255,255,0.6)' },
  input: {
    color: colors.text,
    fontSize: 16,
    textAlign: 'right',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.35)',
    paddingVertical: 6,
  },
});
