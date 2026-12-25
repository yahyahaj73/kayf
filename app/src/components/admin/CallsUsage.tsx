import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { callsApi, TurnUsage } from '@/api/endpoints';
import { alignRight, colors, radius, spacing } from '@/theme';

const gb = (b: number) => (b / 1e9).toFixed(b < 10e9 ? 2 : 0);

/** لوحة التحكم: how much of Cloudflare's free 1,000 GB the calls used this month. */
export function CallsUsage() {
  const [u, setU] = useState<TurnUsage | null>(null);
  useFocusEffect(
    useCallback(() => {
      callsApi
        .adminUsage()
        .then(setU)
        .catch(() => undefined);
    }, []),
  );
  if (!u) return null;
  const pct = Math.min(1, u.bytes / u.stopBytes);
  const tone = u.paused ? colors.danger : u.warning ? colors.warning : colors.success;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>
        المكالمات عبر Cloudflare هذا الشهر: {gb(u.bytes)} من {gb(u.stopBytes)} جيجا
      </Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: tone }]} />
      </View>
      {u.paused ? (
        <Text style={[styles.note, { color: colors.danger }]}>
          المكالمات موقوفة لين بداية الشهر الجاي (عشان ما تدفع).
        </Text>
      ) : u.warning ? (
        <Text style={[styles.note, { color: colors.warning }]}>
          تنبيه: قربنا من الحد. عند {gb(u.stopBytes)} جيجا توقف المكالمات لين الشهر الجاي.
        </Text>
      ) : (
        <Text style={styles.note}>{u.calls} مكالمة · المكالمات المباشرة ما تنحسب</Text>
      )}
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
