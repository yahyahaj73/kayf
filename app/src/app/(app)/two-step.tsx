import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { ApiError } from '@/api/client';
import { privacyApi } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorMessage } from '@/i18n/errors';
import { colors, spacing } from '@/theme';

/**
 * «التحقق بخطوتين», like Telegram: an extra password asked at every new
 * sign-in. Forgotten → the owner sets a replacement from لوحة التحكم.
 */
export default function TwoStepScreen() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [second, setSecond] = useState('');
  const [confirm, setConfirm] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    privacyApi
      .get()
      .then((p) => setEnabled(p.twoStep.enabled))
      .catch(() => setEnabled(false));
  }, []);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.back();
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setBusy(false);
    }
  }

  function turnOn() {
    if (!password) return setError('أدخل كلمة المرور الحالية');
    if (second.length < 6) return setError('كلمة المرور الإضافية ٦ أحرف على الأقل');
    if (second !== confirm) return setError('كلمتا المرور غير متطابقتين');
    if (second === password) return setError('اختر كلمة مختلفة عن كلمة المرور');
    void run(() => privacyApi.enableTwoStep(password, second, hint.trim() || undefined));
  }

  function turnOff() {
    if (!second) return setError('أدخل كلمة المرور الإضافية');
    void run(() => privacyApi.disableTwoStep(second));
  }

  if (enabled === null) return <Screen edges={['bottom']}>{null}</Screen>;

  return (
    <Screen edges={['bottom']}>
      <View style={styles.form}>
        <Text style={styles.note}>
          {enabled
            ? 'التحقق بخطوتين مفعّل: أي جهاز جديد يدخل حسابك يحتاج كلمة المرور الإضافية بعد كلمة المرور.'
            : 'كلمة مرور إضافية تنطلب كل ما دخلت حسابك من جهاز جديد. إذا نسيتها، المالك يقدر يحط لك وحدة بديلة.'}
        </Text>
        {enabled ? (
          <>
            <TextField icon="key" placeholder="كلمة المرور الإضافية" value={second} onChangeText={setSecond} secure />
            <FormError message={error} />
            <Button title="إيقاف التحقق بخطوتين" icon="close-circle" onPress={turnOff} loading={busy} />
          </>
        ) : (
          <>
            <TextField
              icon="lock-closed"
              placeholder="كلمة المرور الحالية"
              value={password}
              onChangeText={setPassword}
              secure
            />
            <TextField
              icon="key"
              placeholder="كلمة المرور الإضافية"
              value={second}
              onChangeText={setSecond}
              secure
              autoComplete="new-password"
            />
            <TextField
              icon="key"
              placeholder="تأكيدها"
              value={confirm}
              onChangeText={setConfirm}
              secure
              autoComplete="new-password"
            />
            <TextField icon="bulb" placeholder="تلميح (اختياري)" value={hint} onChangeText={setHint} maxLength={60} />
            <FormError message={error} />
            <Button title="تفعيل" icon="checkmark-circle" onPress={turnOn} loading={busy} />
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md, paddingTop: spacing.md },
  note: { color: colors.textMuted, fontSize: 14, lineHeight: 22 },
});
