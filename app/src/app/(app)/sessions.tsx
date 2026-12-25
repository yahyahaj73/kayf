import { ApiError } from '@/api/client';
import { errorMessage } from '@/i18n/errors';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SessionInfo, sessionsApi } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { confirm, notice } from '@/lib/confirm';
import { timeLabel } from '@/lib/time';
import { colors, radius, spacing } from '@/theme';

const icon = (s: SessionInfo) =>
  s.platform === 'web' ? 'globe-outline' : s.platform === 'ios' ? 'phone-portrait-outline' : 'phone-portrait';

const where = (s: SessionInfo) => [s.city, s.country].filter(Boolean).join('، ') || 'الموقع غير معروف';

const fullDate = (iso: string) =>
  new Date(iso).toLocaleString('ar', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/** «الجلسات»: every device signed in to this account (like Telegram's Devices). */
export default function SessionsScreen() {
  const [list, setList] = useState<SessionInfo[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList((await sessionsApi.list()).sessions);
    } catch {
      /* pull to retry */
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const notify = (msg: string) => notice(msg);

  async function end(s: SessionInfo) {
    const ok = await confirm('إنهاء الجلسة', `تسجيل خروج «${s.deviceName ?? 'جهاز'}»؟`, [
      { label: 'إنهاء', value: 'yes', destructive: true },
    ]);
    if (ok !== 'yes') return;
    try {
      await sessionsApi.end(s.id);
      await load();
    } catch (e) {
      notify(e instanceof ApiError && e.code === 'SESSION_TOO_NEW' ? errorMessage(e.code) : 'تعذّر إنهاء الجلسة');
    }
  }

  async function endOthers() {
    const ok = await confirm('إنهاء كل الجلسات الأخرى', 'سيتم تسجيل الخروج من كل الأجهزة ما عدا هذا الجهاز.', [
      { label: 'إنهاء الكل', value: 'yes', destructive: true },
    ]);
    if (ok !== 'yes') return;
    try {
      await sessionsApi.endOthers();
      await load();
    } catch (e) {
      notify(e instanceof ApiError && e.code === 'SESSION_TOO_NEW' ? errorMessage(e.code) : 'تعذّر إنهاء الجلسات');
    }
  }

  const current = list.find((s) => s.current);
  const others = list.filter((s) => !s.current);

  const card = (s: SessionInfo, canEnd: boolean) => (
    <View key={s.id} style={styles.card}>
      <View style={styles.iconWrap}>
        <Ionicons name={icon(s)} size={24} color={colors.primaryLight} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.name}>{s.deviceName ?? 'جهاز غير معروف'}</Text>
        <Text style={styles.meta}>
          {/* Version and IP are left-to-right text inside an Arabic line. */}
          كيف {s.appVersion ? `\u2066${s.appVersion}\u2069` : ''} ·{' '}
          {s.platform === 'web' ? 'ويب' : s.platform === 'android' ? 'أندرويد' : (s.platform ?? '')}
        </Text>
        <Text style={styles.meta}>
          {where(s)}
          {s.ip ? ` · \u2066${s.ip}\u2069` : ''}
        </Text>
        <Text style={styles.faint}>
          {s.current ? 'متصل الآن' : `آخر نشاط ${timeLabel(Date.parse(s.lastActiveAt))}`} · أول دخول{' '}
          {fullDate(s.createdAt)}
        </Text>
        {canEnd && <Button title="إنهاء الجلسة" variant="ghost" onPress={() => end(s)} style={styles.endOne} />}
      </View>
    </View>
  );

  return (
    <Screen edges={['bottom']}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primaryLight} />}
      >
        <Text style={styles.section}>هذا الجهاز</Text>
        {current && card(current, false)}
        {others.length > 0 && (
          <Button
            title="إنهاء كل الجلسات الأخرى"
            icon="hand-left-outline"
            variant="danger"
            onPress={endOthers}
            style={styles.endAll}
          />
        )}
        <Text style={styles.section}>الجلسات النشطة</Text>
        {others.length === 0 && !loading && <Text style={styles.empty}>لا توجد أجهزة أخرى</Text>}
        {others.map((s) => card(s, true))}
        <Text style={styles.footer}>
          الموقع تقريبي حسب عنوان IP، ويُحسب على خادم «كيف» نفسه. بيانات المواقع من DB-IP (db-ip.com).
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  card: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  meta: { color: colors.textMuted, fontSize: 13 },
  faint: { color: colors.textFaint, fontSize: 12 },
  endOne: { alignSelf: 'flex-start', marginTop: spacing.xs },
  endAll: { marginTop: spacing.sm },
  empty: { color: colors.textFaint, fontSize: 14 },
  footer: {
    color: colors.textFaint,
    fontSize: 12,
    marginTop: spacing.lg,
    lineHeight: 18,
  },
});
