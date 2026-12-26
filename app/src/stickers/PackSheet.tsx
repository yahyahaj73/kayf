import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { stickersApi } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { useStickers } from '@/chat/ChatProvider';
import type { Sticker, StickerPack } from '@/chat/kinds';
import { notice } from '@/lib/confirm';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '@/theme';
import { StickerView } from './StickerView';

/** Tapping a sticker in a chat: its whole pack, to send from it, add it or take it away. */
export function PackSheet({
  name,
  onClose,
  onSend,
}: {
  name: string | null;
  onClose: () => void;
  /** Not set where nothing can be sent. */
  onSend?: (s: Sticker) => void;
}) {
  const store = useStickers();
  const [pack, setPack] = useState<StickerPack | null>(null);
  const [offered, setOffered] = useState(false);
  const [busy, setBusy] = useState(false);
  const { bottom } = useSafeAreaInsets();
  useEffect(() => {
    setPack(null);
    if (!name) return;
    let live = true;
    stickersApi
      .pack(name)
      .then((r) => {
        if (!live) return;
        setPack(r.pack);
        setOffered(r.offered !== false);
      })
      .catch(() => {
        if (!live) return;
        onClose();
        notice('ما قدرنا نفتح الحزمة', 'تأكد من الإنترنت وحاول مرة ثانية');
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  const mine = !!name && !!store?.has(name);

  async function change() {
    if (!store || !name) return;
    setBusy(true);
    try {
      await (mine ? store.remove(name) : store.add(name));
      onClose();
    } catch {
      notice('ما اكتمل', 'تأكد من الإنترنت وحاول مرة ثانية');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={!!name} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { paddingBottom: spacing.lg + bottom }]}>
        {pack ? (
          <>
            <Text style={styles.title}>{pack.title}</Text>
            <ScrollView contentContainerStyle={styles.grid}>
              {pack.stickers.map((s) => (
                <Pressable
                  key={s.id}
                  disabled={!onSend || pack.emoji}
                  onPress={() => {
                    onClose();
                    onSend?.(s);
                  }}
                  style={({ pressed }) => pressed && { opacity: 0.5 }}
                  accessibilityRole="button"
                  accessibilityLabel={onSend ? `إرسال ملصق ${s.emoji}` : s.emoji}
                >
                  <StickerView s={s} size={pack.emoji ? 42 : 68} still />
                </Pressable>
              ))}
            </ScrollView>
            {mine || offered ? (
              <Button
                title={mine ? 'إزالة الحزمة' : `إضافة الحزمة (${pack.stickers.length})`}
                variant={mine ? 'danger' : undefined}
                onPress={change}
                disabled={busy}
              />
            ) : null}
          </>
        ) : (
          <ActivityIndicator color={colors.primaryLight} style={{ padding: spacing.xl }} />
        )}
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
    maxHeight: '70%',
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
});
