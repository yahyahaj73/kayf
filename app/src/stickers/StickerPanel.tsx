import { useState } from 'react';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useStickers, useSounds } from '@/chat/ChatProvider';
import type { Sticker } from '@/chat/kinds';
import { confirm, notice } from '@/lib/confirm';
import type { SavedSticker } from '@/sounds/store';
import { colors, radius, spacing } from '@/theme';
import { AddPack } from './AddPack';
import { StickerView } from './StickerView';

const SIZE = 68;
type Cell = { key: string; s?: Sticker; mine?: SavedSticker };

/** Under the input bar, like Telegram: recent · favourites · mine · each pack · «إضافة حزمة». */
export function StickerPanel({
  onPick,
  onMine,
}: {
  onPick: (s: Sticker) => void;
  /** One I cut out of a photo. */
  onMine: (s: SavedSticker) => void;
}) {
  const store = useStickers();
  const cut = useSounds()?.stickers ?? [];
  const [chosen, setTab] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (!store) return null;

  const tab = chosen ?? (store.recent.length ? 'recent' : (store.packs[0]?.name ?? 'recent'));
  const pack = store.packs.find((p) => p.name === tab);
  const cells: Cell[] =
    tab === 'cut'
      ? cut.map((m) => ({ key: m.uri, mine: m }))
      : (tab === 'recent' ? store.recent : tab === 'fav' ? store.favorites : (pack?.stickers ?? [])).map((s) => ({
          key: s.id,
          s,
        }));

  async function hold(s: Sticker) {
    const on = store!.isFavorite(s.id);
    const ok = await confirm('ملصق', s.emoji, [{ label: on ? 'إزالة من المفضلة' : 'إضافة للمفضلة ⭐', value: 'fav' }]);
    if (ok) store!.toggleFavorite(s);
  }

  async function removePack(name: string, title: string) {
    const ok = await confirm(title, 'تشيل الحزمة من عندك؟ تقدر تضيفها مرة ثانية.', [
      { label: 'إزالة الحزمة', value: 'yes', destructive: true },
    ]);
    if (!ok) return;
    setTab(null);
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
      >
        <Pressable
          onPress={() => setAdding(true)}
          style={[styles.tab, styles.add]}
          accessibilityRole="button"
          accessibilityLabel="إضافة حزمة"
        >
          <Ionicons name="add" size={24} color="#fff" />
        </Pressable>
        {icon('recent', 'time-outline', 'المستخدمة أخيراً')}
        {icon('fav', 'star-outline', 'المفضلة')}
        {cut.length ? icon('cut', 'cut-outline', 'ملصقاتي') : null}
        {store.packs.map((p) => (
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
      {pack ? <Text style={styles.title}>{pack.title}</Text> : null}
      <FlatList
        key={tab}
        data={cells}
        keyExtractor={(c) => c.key}
        numColumns={4}
        keyboardShouldPersistTaps="handled"
        columnWrapperStyle={styles.line}
        contentContainerStyle={{ paddingVertical: spacing.sm, gap: spacing.sm }}
        initialNumToRender={16}
        windowSize={5}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {tab === 'fav'
              ? 'اضغط مطوّلاً على ملصق عشان تضيفه للمفضلة'
              : 'انسخ رابط حزمة من تلجرام، واضغط + عشان تجيبها هنا'}
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => (item.s ? onPick(item.s) : onMine(item.mine!))}
            onLongPress={item.s ? () => void hold(item.s!) : undefined}
            style={({ pressed }) => [styles.cell, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
            accessibilityLabel={item.s ? `ملصق ${item.s.emoji}` : 'ملصقي'}
          >
            {item.s ? (
              <StickerView s={item.s} size={SIZE} still />
            ) : (
              <Image source={{ uri: item.mine!.uri }} style={{ width: SIZE, height: SIZE }} resizeMode="contain" />
            )}
          </Pressable>
        )}
      />
      <AddPack visible={adding} onClose={() => setAdding(false)} onAdded={(name) => setTab(name)} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { width: '100%', height: 290 },
  tabs: { flexGrow: 0 },
  tabsIn: { gap: 6, paddingVertical: 4 },
  tab: { width: 44, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.surfaceRaised },
  add: { backgroundColor: colors.primary },
  title: { color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingTop: 4 },
  line: { justifyContent: 'space-between' },
  cell: { width: '24%', alignItems: 'center', justifyContent: 'center', minHeight: SIZE },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', padding: spacing.xl, lineHeight: 22 },
});
