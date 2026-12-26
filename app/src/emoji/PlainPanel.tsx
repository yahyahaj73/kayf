import { useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStickers } from '@/chat/ChatProvider';
import { colors, radius, spacing } from '@/theme';
import { PLAIN } from './plain';

const COLUMNS = 8;

/** The phone's own emoji: recent, then by kind. */
export function PlainPanel({ onPick }: { onPick: (e: string) => void }) {
  const store = useStickers();
  // What was recent when it opened: the list doesn't jump under the finger.
  const [recent] = useState(() => store?.recentPlain ?? []);
  const kinds = [{ key: 'recent', label: 'المستخدمة أخيراً', icon: 'time-outline' as const, list: recent }, ...PLAIN];
  const [tab, setTab] = useState(recent.length ? 'recent' : PLAIN[0]!.key);
  const now = kinds.find((k) => k.key === tab)!;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={styles.tabs}
        keyboardShouldPersistTaps="handled"
      >
        {kinds.map((k) => (
          <Pressable
            key={k.key}
            onPress={() => setTab(k.key)}
            style={[styles.tab, tab === k.key && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityLabel={k.label}
            accessibilityState={{ selected: tab === k.key }}
          >
            <Ionicons name={k.icon} size={21} color={tab === k.key ? colors.primaryLight : colors.textMuted} />
          </Pressable>
        ))}
      </ScrollView>
      <FlatList
        key={tab}
        data={now.list}
        keyExtractor={(e) => e}
        numColumns={COLUMNS}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={48}
        ListEmptyComponent={<Text style={styles.empty}>اللي تستخدمه يطلع هنا</Text>}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onPick(item)}
            style={({ pressed }) => [styles.cell, pressed && { opacity: 0.5 }]}
            accessibilityRole="button"
            accessibilityLabel={item}
          >
            <Text style={styles.emoji}>{item}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { gap: 4, paddingVertical: 4 },
  tab: { width: 40, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.surfaceRaised },
  cell: { width: `${100 / COLUMNS}%`, height: 46, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 29, lineHeight: 38 },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', padding: spacing.xl },
});
