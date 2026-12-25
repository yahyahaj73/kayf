import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { DEMO_ACCOUNTS, resetDemo } from '@/api/demo/server';
import { colors, radius, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

/** Shown on the login screen of the offline demo build only. */
export function DemoBanner({ onPick }: { onPick: (username: string, password: string) => void }) {
  async function onReset() {
    await resetDemo();
    notice('تمت إعادة الضبط', 'رجعت كل البيانات التجريبية لحالتها الأولى.');
  }

  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Ionicons name="flask" size={18} color={colors.warning} />
        <Text style={styles.title}>نسخة تجريبية بدون إنترنت</Text>
      </View>
      <Text style={styles.text}>كل البيانات وهمية ومحفوظة في جوالك فقط. اختر حساباً للدخول بسرعة:</Text>
      <View style={styles.row}>
        <Pressable
          style={styles.chip}
          onPress={() => onPick(DEMO_ACCOUNTS.owner.username, DEMO_ACCOUNTS.owner.password)}
        >
          <Ionicons name="shield-checkmark" size={16} color={colors.warning} />
          <Text style={styles.chipText}>المالك</Text>
        </Pressable>
        <Pressable
          style={styles.chip}
          onPress={() => onPick(DEMO_ACCOUNTS.member.username, DEMO_ACCOUNTS.member.password)}
        >
          <Ionicons name="person" size={16} color={colors.primaryLight} />
          <Text style={styles.chipText}>عضو (أحمد)</Text>
        </Pressable>
        <Pressable style={styles.chip} onPress={onReset}>
          <Ionicons name="refresh" size={16} color={colors.textMuted} />
          <Text style={styles.chipText}>إعادة ضبط</Text>
        </Pressable>
      </View>
      <Text style={styles.small}>
        أعضاء آخرون: sara.k و faisal (نشطين)، khalid_99 و noura (بانتظار الموافقة). كلمة مرورهم password-123
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderColor: colors.warning,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.lg,
    backgroundColor: 'rgba(255,176,32,0.06)',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: { color: colors.warning, fontWeight: '700', fontSize: 15 },
  text: { color: colors.textMuted, fontSize: 13, lineHeight: 20 },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chipText: { color: colors.text, fontSize: 14 },
  small: { color: colors.textFaint, fontSize: 12, lineHeight: 18 },
});
