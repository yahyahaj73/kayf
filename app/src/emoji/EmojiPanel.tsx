import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStickers } from '@/chat/ChatProvider';
import type { Sticker } from '@/chat/kinds';
import type { SavedSticker } from '@/sounds/store';
import { PackPanel } from '@/stickers/PackPanel';
import { colors, radius, spacing } from '@/theme';
import type { EmojiRef } from './entities';
import { PlainPanel } from './PlainPanel';

type Tab = 'plain' | 'premium' | 'stickers';
/** Where I was last time (until the app closes). */
let last: Tab = 'plain';

/** Under the input bar: إيموجي · مميز · ملصقات, and ⌫. */
export function EmojiPanel({
  onEmoji,
  onErase,
  onSticker,
  onMySticker,
}: {
  onEmoji: (plain: string, ref?: EmojiRef) => void;
  onErase?: () => void;
  /** Not set: emoji only (reactions). */
  onSticker?: (s: Sticker) => void;
  onMySticker?: (s: SavedSticker) => void;
}) {
  const store = useStickers();
  const [tab, setTabNow] = useState<Tab>(onSticker || last !== 'stickers' ? last : 'plain');
  const setTab = (t: Tab) => {
    last = t;
    setTabNow(t);
  };
  const tabs: [Tab, string][] = [
    ['plain', 'إيموجي'],
    ['premium', 'مميز ✨'],
  ];
  if (onSticker) tabs.push(['stickers', 'ملصقات']);
  return (
    <View style={styles.panel}>
      <View style={styles.top}>
        <View style={styles.tabs}>
          {tabs.map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => setTab(key)}
              style={[styles.tab, tab === key && styles.tabOn]}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === key }}
            >
              <Text style={[styles.label, tab === key && { color: colors.text }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {onErase && tab !== 'stickers' ? (
          <Pressable onPress={onErase} hitSlop={8} style={styles.erase} accessibilityLabel="مسح">
            <Ionicons name="backspace-outline" size={24} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {tab === 'plain' ? (
        <PlainPanel
          onPick={(e) => {
            store?.usedEmoji(e);
            onEmoji(e);
          }}
        />
      ) : tab === 'premium' ? (
        <PackPanel
          key="premium"
          emoji
          onPick={(s) => {
            const ref: EmojiRef = {
              id: s.id,
              kind: s.kind,
              emoji: s.emoji,
              pack: s.pack,
              ...(s.tint ? { tint: true } : {}),
            };
            store?.usedEmoji(ref);
            onEmoji(s.emoji, ref);
          }}
        />
      ) : (
        <PackPanel key="stickers" onPick={(s) => onSticker!(s as Sticker)} onMine={onMySticker} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { width: '100%', height: 320 },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: 4 },
  tabs: { flex: 1, flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.pill, padding: 3 },
  tab: { flex: 1, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.primary },
  label: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  erase: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
});
