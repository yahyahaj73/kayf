import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useChatEngine, useStickers } from '@/chat/ChatProvider';
import type { ChatMessage } from '@/chat/engine';
import type { Reaction } from '@/chat/kinds';
import { EmojiPanel } from '@/emoji/EmojiPanel';
import type { EmojiRef } from '@/emoji/entities';
import { QUICK } from '@/emoji/plain';
import { notice } from '@/lib/confirm';
import { StickerView } from '@/stickers/StickerView';
import { colors, radius, spacing } from '@/theme';

/** Put mine on a message; the same one again takes it away. */
export function useReact() {
  const engine = useChatEngine();
  return (m: ChatMessage, plain: string, ref?: EmojiRef) => {
    const mine = m.reactions?.find((r) => r.user === engine?.userId);
    const same = !!mine && (ref ? mine.ref?.id === ref.id : !mine.ref && mine.e === plain);
    engine
      ?.react(m.peer, m.id, same ? null : { user: engine.userId, e: plain, ref })
      .catch(() => notice('ما وصل التفاعل', 'تأكد من الإنترنت وحاول مرة ثانية'));
  };
}

/** ❤️ 👍 😂 … over the message's menu; «+» for any other. */
export function ReactionBar({ m, onDone }: { m: ChatMessage; onDone: () => void }) {
  const react = useReact();
  const store = useStickers();
  const me = useChatEngine()?.userId;
  const [more, setMore] = useState(false);
  const mine = m.reactions?.find((r) => r.user === me);
  const premium = store?.recentEmoji[0];
  const pick = (plain: string, ref?: EmojiRef) => {
    react(m, plain, ref);
    onDone();
  };
  return (
    <View style={styles.bar}>
      {premium ? (
        <Pressable
          onPress={() => pick(premium.emoji, premium)}
          style={[styles.one, mine?.ref?.id === premium.id && styles.on]}
          accessibilityRole="button"
          accessibilityLabel={`تفاعل مميز ${premium.emoji}`}
        >
          <StickerView s={premium} size={32} />
        </Pressable>
      ) : null}
      {QUICK.slice(0, premium ? 6 : 7).map((e) => (
        <Pressable
          key={e}
          onPress={() => pick(e)}
          style={[styles.one, mine && !mine.ref && mine.e === e && styles.on]}
          accessibilityRole="button"
          accessibilityLabel={`تفاعل ${e}`}
        >
          <Text style={styles.emoji}>{e}</Text>
        </Pressable>
      ))}
      <Pressable
        onPress={() => setMore(true)}
        style={[styles.one, styles.more]}
        accessibilityRole="button"
        accessibilityLabel="تفاعل ثاني"
      >
        <Ionicons name="add" size={24} color={colors.text} />
      </Pressable>
      <Picker visible={more} onClose={() => setMore(false)} onPick={pick} />
    </View>
  );
}

function Picker({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (plain: string, ref?: EmojiRef) => void;
}) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { paddingBottom: spacing.md + bottom }]}>
        <EmojiPanel
          onEmoji={(plain, ref) => {
            onClose();
            onPick(plain, ref);
          }}
        />
      </View>
    </Modal>
  );
}

/** Under a message: what each of us felt. A tap puts the same one, or takes mine back. */
export function ReactionChips({ m }: { m: ChatMessage }) {
  const react = useReact();
  const me = useChatEngine()?.userId;
  if (!m.reactions?.length) return null;
  const groups = new Map<string, { r: Reaction; users: string[] }>();
  for (const r of m.reactions) {
    const key = r.ref?.id ?? r.e;
    const g = groups.get(key);
    if (g) g.users.push(r.user);
    else groups.set(key, { r, users: [r.user] });
  }
  return (
    <View style={styles.chips}>
      {[...groups].map(([key, { r, users }]) => (
        <Pressable
          key={key}
          onPress={() => react(m, r.e, r.ref)}
          hitSlop={4}
          style={[styles.chip, users.includes(me ?? '') && styles.chipMine]}
          accessibilityRole="button"
          accessibilityLabel={`تفاعل ${r.e}${users.length > 1 ? ' من الاثنين' : ''}`}
        >
          {r.ref ? <StickerView s={r.ref} size={22} /> : <Text style={styles.chipEmoji}>{r.e}</Text>}
          {users.length > 1 ? <Text style={styles.count}>{users.length}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    padding: 4,
  },
  one: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.primary },
  more: { backgroundColor: colors.surface },
  emoji: { fontSize: 27, lineHeight: 36 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.md,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    height: 30,
  },
  chipMine: { backgroundColor: colors.primary },
  chipEmoji: { fontSize: 17, lineHeight: 24 },
  count: { color: colors.text, fontSize: 13, fontWeight: '700' },
});
