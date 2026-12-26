import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AdminUser, Badge, libraryApi, stickersApi } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { VerifiedName } from '@/components/VerifiedName';
import type { Sticker } from '@/chat/kinds';
import { StickerView } from '@/stickers/StickerView';
import { colors, radius, spacing } from '@/theme';

/** «توثيق»: the mark next to a member's name: ours, or any emoji of the owner's packs. */
export function BadgeSheet({
  user,
  onClose,
  onSave,
}: {
  user: AdminUser | null;
  onClose: () => void;
  onSave: (verified: boolean, emoji: string | null) => void;
}) {
  const { bottom } = useSafeAreaInsets();
  const [packs, setPacks] = useState<{ title: string; stickers: Sticker[] }[] | null>(null);
  const [chosen, setChosen] = useState<Sticker | null>(null);
  const open = !!user;
  useEffect(() => {
    if (!open) return;
    setChosen((user?.badge?.emoji as Sticker | undefined) ?? null);
    let live = true;
    void (async () => {
      const { packs: all } = await libraryApi.list();
      const mine = all.filter((p) => p.emoji && !p.withdrawn);
      const full = await Promise.all(mine.map((p) => stickersApi.pack(p.name)));
      if (live) setPacks(full.map((r) => ({ title: r.pack.title, stickers: r.pack.stickers })));
    })().catch(() => live && setPacks([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const badge: Badge = chosen ? { emoji: chosen } : {};
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { paddingBottom: spacing.lg + bottom }]}>
        <Text style={styles.title}>توثيق الحساب</Text>
        <View style={styles.look}>
          <VerifiedName name={user?.displayName ?? ''} badge={badge} style={styles.name} size={24} moving />
        </View>
        <ScrollView contentContainerStyle={{ gap: spacing.sm }}>
          <Pressable
            onPress={() => setChosen(null)}
            style={[styles.own, !chosen && styles.on]}
            accessibilityRole="button"
          >
            <VerifiedName name="علامة كيف" badge={{}} style={styles.ownText} size={26} />
          </Pressable>
          {packs === null ? <ActivityIndicator color={colors.primaryLight} /> : null}
          {packs?.length === 0 ? (
            <Text style={styles.note}>أضف حزمة إيموجي من «الملصقات والإيموجي» عشان تختار منها.</Text>
          ) : null}
          {packs?.map((p, i) => (
            <View key={i}>
              <Text style={styles.note}>{p.title}</Text>
              <View style={styles.grid}>
                {p.stickers.map((s) => (
                  <Pressable
                    key={s.id}
                    onPress={() => setChosen(s)}
                    style={[styles.cell, chosen?.id === s.id && styles.on]}
                    accessibilityRole="button"
                    accessibilityLabel={`علامة ${s.emoji}`}
                  >
                    <StickerView s={s} size={36} still />
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
        <Button title={user?.badge ? 'حفظ' : 'توثيق'} onPress={() => onSave(true, chosen?.id ?? null)} />
        {user?.badge ? <Button title="إلغاء التوثيق" variant="danger" onPress={() => onSave(false, null)} /> : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    maxHeight: '80%',
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  look: { alignItems: 'center' },
  name: { color: colors.text, fontSize: 20, fontWeight: '700' },
  own: { padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, alignItems: 'center' },
  ownText: { color: colors.text, fontSize: 15 },
  on: { backgroundColor: colors.primaryDark },
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4 },
  cell: { width: 46, height: 46, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
});
