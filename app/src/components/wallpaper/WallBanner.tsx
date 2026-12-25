import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useChatEngine, useWallpaper } from '@/chat/ChatProvider';
import { notice } from '@/lib/confirm';
import { alignRight, colors, radius, spacing } from '@/theme';

/** The friend put a wallpaper on my side of the chat: keep it or remove it. */
export function WallBanner({ peer, name }: { peer: string; name: string }) {
  const engine = useChatEngine();
  useWallpaper(peer); // redraws with the engine
  const [busy, setBusy] = useState(false);
  const wall = engine?.walls?.of(peer);
  if (!engine || !wall || wall.kept) return null;

  const answer = async (keep: boolean) => {
    setBusy(true);
    try {
      await (keep ? engine.walls.keep(peer) : engine.walls.drop(peer));
    } catch {
      notice('ما اكتمل', 'تأكد من الإنترنت وحاول مرة ثانية');
    } finally {
      setBusy(false);
    }
  };
  const btn = (label: string, keep: boolean) => (
    <Pressable
      testID={keep ? 'wall-keep' : 'wall-remove'}
      disabled={busy}
      onPress={() => void answer(keep)}
      style={({ pressed }) => [styles.btn, keep && styles.main, (pressed || busy) && { opacity: 0.6 }]}
      accessibilityRole="button"
    >
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.box}>
      <Text style={styles.text}>{name} غيّر خلفية المحادثة</Text>
      <View style={styles.row}>
        {btn('اعتماد', true)}
        {btn('إزالة', false)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    margin: spacing.sm,
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  text: { color: colors.text, fontSize: 14, textAlign: alignRight },
  row: { flexDirection: 'row', gap: spacing.sm },
  btn: {
    flex: 1,
    paddingVertical: 9,
    alignItems: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
  main: { backgroundColor: colors.primary },
  btnText: { color: colors.text, fontSize: 14, fontWeight: '600' },
});
