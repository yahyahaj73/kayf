import { useState } from 'react';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStickers, useSounds } from '@/chat/ChatProvider';
import type { Sticker } from '@/chat/kinds';
import type { EmojiRef } from '@/emoji/entities';
import { confirm, notice } from '@/lib/confirm';
import type { SavedSticker } from '@/sounds/store';
import { colors, radius, spacing } from '@/theme';
import { StickerView } from './StickerView';
import { Suggestions } from './Suggestions';

type Cell = { key: string; s?: Sticker | EmojiRef; mine?: SavedSticker };

/**
 * «ملصقات» or «مميز»: «+» (what شات كيف suggests) · recent · favourites · mine · each
 * pack I took. The two look the same, only the size differs.
 */
export function PackPanel({
  emoji,
  onPick,
  onMine,
}: {
  emoji?: boolean;
  onPick: (s: Sticker | EmojiRef) => void;
  /** One I cut out of a photo (stickers only). */
  onMine?: (s: SavedSticker) => void;
}) {
  const store = useStickers();
  const saved = useSounds()?.stickers;
  const cut = (onMine && saved) || [];
  const packs = store?.packs.filter((p) => !!p.emoji === !!emoji) ?? [];
  // As it was when it opened: using one or taking a pack doesn't move anything under the finger.
  const [recent] = useState<(Sticker | EmojiRef)[]>(() => (emoji ? store?.recentEmoji : store?.recent) ?? []);
  const [tab, setTab] = useState(recent.length ? 'recent' : (packs[0]?.name ?? 'more'));
  if (!store) return null;

  const pack = packs.find((p) => p.name === tab);
  const [columns, size] = emoji ? [7, 38] : [4, 68];
  const cells: Cell[] =
    tab === 'cut'
      ? cut.map((m) => ({ key: m.uri, mine: m }))
      : (tab === 'recent'
          ? recent.filter((s) => !store.isGone(s.id))
          : tab === 'fav'
            ? store.favorites
            : (pack?.stickers ?? [])
        ).map((s) => ({
          key: s.id,
          s,
        }));

  async function hold(s: Sticker) {
    const on = store!.isFavorite(s.id);
    const ok = await confirm('ملصق', s.emoji, [{ label: on ? 'إزالة من المفضلة' : 'إضافة للمفضلة ⭐', value: 'fav' }]);
    if (ok) store!.toggleFavorite(s);
  }

  async function removePack(name: string, title: string) {
    const ok = await confirm(title, 'تشيل الحزمة من عندك؟ تقدر تضيفها مرة ثانية من الاقتراحات.', [
      { label: 'إزالة الحزمة', value: 'yes', destructive: true },
    ]);
    if (!ok) return;
    setTab('more');
    await store!.remove(name).catch(() => notice('ما اكتمل', 'تأكد من الإنترنت وحاول مرة ثانية'));
  }

  const icon = (key: string, name: React.ComponentProps<typeof Ionicons>['name'], label: string) => (
    <Pressable
      key={key}
      onPress={() => setTab(key)}
      style={[styles.tab, tab === key && styles.tabOn]}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: tab === key }}
    >
      <Ionicons name={name} size={22} color={tab === key ? colors.primaryLight : colors.textMuted} />
    </Pressable>
  );

  return (
    <View style={styles.panel}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabs}
        contentContainerStyle={styles.tabsIn}
        keyboardShouldPersistTaps="handled"
      >
        {icon('more', 'add-circle-outline', 'اقتراحات شات كيف')}
        {icon('recent', 'time-outline', 'المستخدمة أخيراً')}
        {emoji ? null : icon('fav', 'star-outline', 'المفضلة')}
        {cut.length ? icon('cut', 'cut-outline', 'ملصقاتي') : null}
        {packs.map((p) => (
          <Pressable
            key={p.name}
            onPress={() => setTab(p.name)}
            onLongPress={() => void removePack(p.name, p.title)}
            style={[styles.tab, tab === p.name && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityLabel={p.title}
            accessibilityState={{ selected: tab === p.name }}
          >
            <StickerView s={p.stickers[0]!} size={30} still />
          </Pressable>
        ))}
      </ScrollView>
      {tab === 'more' ? (
        <Suggestions emoji={!!emoji} />
      ) : (
        <>
          {pack ? <Text style={styles.title}>{pack.title}</Text> : null}
          <FlatList
            key={tab}
            data={cells}
            keyExtractor={(c) => c.key}
            numColumns={columns}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingVertical: spacing.sm, gap: spacing.sm }}
            initialNumToRender={emoji ? 42 : 16}
            windowSize={5}
            ListEmptyComponent={
              <Text style={styles.empty}>
                {tab === 'fav' ? 'اضغط مطوّلاً على ملصق عشان تضيفه للمفضلة' : 'اللي تستخدمه يطلع هنا'}
              </Text>
            }
            renderItem={({ item }) => (
              <Pressable
                onPress={() => (item.s ? onPick(item.s) : onMine?.(item.mine!))}
                onLongPress={item.s && !emoji ? () => void hold(item.s as Sticker) : undefined}
                style={({ pressed }) => [
                  { width: `${100 / columns}%`, minHeight: size, alignItems: 'center' },
                  pressed && { opacity: 0.6 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={item.s ? `${emoji ? 'إيموجي' : 'ملصق'} ${item.s.emoji}` : 'ملصقي'}
              >
                {item.s ? (
                  <StickerView s={item.s} size={size} still />
                ) : (
                  <Image source={{ uri: item.mine!.uri }} style={{ width: size, height: size }} resizeMode="contain" />
                )}
              </Pressable>
            )}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1 },
  tabs: { flexGrow: 0, flexShrink: 0 },
  tabsIn: { gap: 6, paddingVertical: 4 },
  tab: { width: 44, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.surfaceRaised },
  title: { color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingTop: 4 },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', padding: spacing.xl, lineHeight: 22 },
});
