import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useStickers } from '@/chat/ChatProvider';
import type { SuggestedPack } from '@/chat/kinds';
import { notice } from '@/lib/confirm';
import { alignRight, colors, radius, spacing } from '@/theme';
import { PackSheet } from './PackSheet';
import { StickerView } from './StickerView';

/** «اقتراحات شات كيف»: packs the administration offers; each one takes what they like. */
export function Suggestions({ emoji }: { emoji: boolean }) {
  const store = useStickers();
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const list = store?.suggested.filter((p) => p.emoji === emoji) ?? [];

  async function change(p: SuggestedPack) {
    if (!store || busy) return;
    setBusy(p.name);
    try {
      await (store.has(p.name) ? store.remove(p.name) : store.add(p.name));
    } catch {
      notice('ما اكتمل', 'تأكد من الإنترنت وحاول مرة ثانية');
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>اقتراحات شات كيف</Text>
      {list.length ? null : <Text style={styles.empty}>ما فيه حزم جديدة للحين</Text>}
      {list.map((p) => {
        const mine = !!store?.has(p.name);
        return (
          <View key={p.name} style={styles.card}>
            <View style={styles.head}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {p.title}
                </Text>
                <Text style={styles.count}>
                  {p.count} {emoji ? 'إيموجي' : 'ملصق'}
                </Text>
              </View>
              <Pressable
                onPress={() => void change(p)}
                style={[styles.button, mine && styles.off]}
                accessibilityRole="button"
                accessibilityLabel={`${mine ? 'إزالة' : 'إضافة'} ${p.title}`}
              >
                {busy === p.name ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.buttonText}>{mine ? 'إزالة' : 'إضافة'}</Text>
                )}
              </Pressable>
            </View>
            <Pressable onPress={() => setOpen(p.name)} style={styles.preview} accessibilityLabel={`عرض ${p.title}`}>
              {p.preview.map((s) => (
                <StickerView key={s.id} s={s} size={emoji ? 40 : 54} still />
              ))}
            </Pressable>
          </View>
        );
      })}
      <PackSheet name={open} onClose={() => setOpen(null)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm, paddingVertical: spacing.sm },
  heading: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', padding: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.sm, gap: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: alignRight },
  count: { color: colors.textMuted, fontSize: 12, textAlign: alignRight },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    minWidth: 76,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { backgroundColor: colors.surfaceRaised },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  preview: { flexDirection: 'row', justifyContent: 'space-around' },
});
