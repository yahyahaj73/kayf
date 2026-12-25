import { StyleSheet, Text } from 'react-native';
import { router } from 'expo-router';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { Screen } from '@/components/Screen';
import { colors, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

export default function ChangePasswordScreen() {
  return (
    <Screen scroll edges={['bottom']}>
      <Text style={styles.note}>بعد التغيير يتم تسجيل خروجك من كل الأجهزة الأخرى.</Text>
      <ChangePasswordForm
        onDone={() => {
          notice('تم تغيير كلمة المرور');
          router.back();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  note: { color: colors.textMuted, fontSize: 14, marginBottom: spacing.lg },
});
