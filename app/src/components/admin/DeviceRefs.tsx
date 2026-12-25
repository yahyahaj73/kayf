import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { AdminDevice } from '@/api/endpoints';
import { notice } from '@/lib/confirm';
import { timeLabel } from '@/lib/time';
import { alignRight, colors, spacing } from '@/theme';

/** `48205173` → `4820 5173`. */
export const refText = (ref: number) => String(ref).replace(/(\d{4})(?=\d)/, '$1 ');

/** The account's reference numbers, one per phone, the last used first (administration only). */
export function DeviceRefs({ devices }: { devices: AdminDevice[] }) {
  if (!devices.length) return <Text style={styles.none}>الآيدي يطلع بعد ما يفتح النسخة الجديدة</Text>;
  return (
    <View style={{ gap: 6 }}>
      {devices.map((d, i) => (
        <Pressable
          key={d.ref}
          onPress={() =>
            void Clipboard.setStringAsync(String(d.ref)).then(() => notice('تم نسخ الآيدي', refText(d.ref)))
          }
          style={styles.row}
          accessibilityRole="button"
          accessibilityLabel={`نسخ الآيدي ${d.ref}`}
        >
          <Ionicons
            name={d.platform === 'web' ? 'globe-outline' : 'phone-portrait-outline'}
            size={18}
            color={i ? colors.textFaint : colors.primaryLight}
          />
          <Text style={[styles.ref, i > 0 && { color: colors.textMuted }]}>{refText(d.ref)}</Text>
          <Text style={styles.about} numberOfLines={1}>
            {`${d.name ?? 'جهاز'} · ${timeLabel(new Date(d.lastAt).getTime())}`}
          </Text>
          <Ionicons name="copy-outline" size={16} color={colors.textFaint} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  ref: { color: colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'], writingDirection: 'ltr' },
  about: { flex: 1, color: colors.textFaint, fontSize: 12, textAlign: alignRight },
  none: { color: colors.textFaint, fontSize: 12, textAlign: alignRight },
});
