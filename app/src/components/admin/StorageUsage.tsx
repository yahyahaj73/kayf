import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { storageApi } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { confirm, notice } from '@/lib/confirm';
import { alignRight, colors, radius, spacing } from '@/theme';

type Usage = Awaited<ReturnType<typeof storageApi.get>>;
const mb = (b: number) => (b / 1024 / 1024).toFixed(b < 100 * 1024 * 1024 ? 1 : 0);

/**
 * لوحة التحكم: the free database's space (1 GB), and a temporary
 * «تفضية الوسائط» button for testing (removed before the move to our server).
 */
export function StorageUsage() {
  const [u, setU] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    storageApi
      .get()
      .then(setU)
      .catch(() => undefined);
  }, []);
  useFocusEffect(load);
  if (!u) return null;

  async function purge() {
    const ok = await confirm('تفضية الوسائط', 'حذف كل الصور والفيديوهات والملفات من السيرفر؟ الرسائل النصية تبقى.', [
      { label: 'حذف الكل', value: 'yes', destructive: true },
    ]);
    if (ok !== 'yes') return;
    setBusy(true);
    try {
      await storageApi.purgeMedia();
      load();
    } catch {
      const msg = 'تعذّر الحذف';
      notice(msg);
    } finally {
      setBusy(false);
    }
  }

  const pct = Math.min(1, u.databaseBytes / u.limitBytes);
  const tone = u.databaseBytes >= u.warnBytes ? colors.danger : pct > 0.5 ? colors.warning : colors.success;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>
        مساحة السيرفر: {mb(u.databaseBytes)} من {mb(u.limitBytes)} ميقا
      </Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: tone }]} />
      </View>
      <Text style={styles.note}>
        الوسائط: {mb(u.mediaBytes)} ميقا · {u.mediaFiles} ملف
      </Text>
      <Button title="تفضية الوسائط" icon="trash" variant="secondary" onPress={purge} loading={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  title: { color: colors.text, fontSize: 14, fontWeight: '600', textAlign: alignRight },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  note: { color: colors.textMuted, fontSize: 12, textAlign: alignRight },
});
