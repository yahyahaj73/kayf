import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine } from '@/chat/ChatProvider';
import { backupInfo } from '@/chat/engine/backup';
import { alignRight, colors, radius, spacing } from '@/theme';

/** On a fresh phone with no chats: «عندك نسخة احتياطية · استعادة». */
export function BackupBanner({ show }: { show: boolean }) {
  const engine = useChatEngine();
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!show || !engine?.backup) return;
    let live = true;
    void (async () => {
      if (await engine.backup.enabled()) return;
      const info = await backupInfo();
      if (live) setHas(!!info);
    })();
    return () => {
      live = false;
    };
  }, [show, engine]);
  if (!show || !has) return null;
  return (
    <Pressable style={styles.box} onPress={() => router.push('/backup')} accessibilityRole="button">
      <Ionicons name="cloud-download" size={22} color={colors.primaryLight} />
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>عندك نسخة احتياطية</Text>
        <Text style={styles.text}>استرجع محادثاتك و«ذكرياتي» بكلمة مرور النسخة.</Text>
      </View>
      <Text style={styles.cta}>استعادة</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  title: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: alignRight },
  text: { color: colors.textMuted, fontSize: 13, textAlign: alignRight },
  cta: { color: colors.primaryLight, fontSize: 15, fontWeight: '700' },
});
