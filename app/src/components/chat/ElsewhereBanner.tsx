import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useChatEngine } from '@/chat/ChatProvider';
import { Button } from '@/components/Button';
import { confirm } from '@/lib/confirm';
import { alignRight, colors, radius, spacing } from '@/theme';

/**
 * The account's chats are on its other phone (one chat phone per account for
 * now): explain it, and let the user move them here.
 */
export function ElsewhereBanner() {
  const engine = useChatEngine();
  const [busy, setBusy] = useState(false);
  if (!engine?.elsewhere) return null;

  async function move() {
    const ok = await confirm(
      'نقل المحادثات لهذا الجوال؟',
      'الجوال الثاني بيوقف يستقبل الرسائل والمكالمات. الرسائل اللي ما وصلت له للحين بتضيع.',
      [{ label: 'نقل لهنا', value: 'yes' }],
    );
    if (ok !== 'yes') return;
    setBusy(true);
    try {
      await engine!.moveChatsHere();
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.title}>محادثاتك شغّالة الحين على جوال ثاني</Text>
      <Text style={styles.text}>حسابك يقدر يستقبل المحادثات والمكالمات على جوال واحد بس في نفس الوقت (للحين).</Text>
      <Button
        title="نقل المحادثات لهذا الجوال"
        icon="phone-portrait-outline"
        onPress={() => void move()}
        loading={busy}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    margin: spacing.md,
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  title: { color: colors.text, fontSize: 16, fontWeight: '700', textAlign: alignRight },
  text: { color: colors.textMuted, fontSize: 13, textAlign: alignRight },
});
