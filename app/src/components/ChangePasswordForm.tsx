import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { errorMessage } from '@/i18n/errors';
import { spacing } from '@/theme';
import { Button } from './Button';
import { FormError } from './FormError';
import { TextField } from './TextField';

export function ChangePasswordForm({
  currentLabel = 'كلمة المرور الحالية',
  onDone,
}: {
  currentLabel?: string;
  onDone?: () => void;
}) {
  const { changePassword } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    if (!current) return setError(`أدخل ${currentLabel}`);
    if (next.length < 8) return setError('كلمة المرور الجديدة ٨ أحرف على الأقل');
    if (next !== confirm) return setError('كلمتا المرور غير متطابقتين');
    setLoading(true);
    setError(null);
    try {
      await changePassword(current, next);
      onDone?.();
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.form}>
      <TextField icon="key" placeholder={currentLabel} value={current} onChangeText={setCurrent} secure />
      <TextField
        icon="lock-closed"
        placeholder="كلمة المرور الجديدة"
        value={next}
        onChangeText={setNext}
        secure
        textContentType="newPassword"
        autoComplete="new-password"
      />
      <TextField
        icon="lock-closed"
        placeholder="تأكيد كلمة المرور الجديدة"
        value={confirm}
        onChangeText={setConfirm}
        secure
        textContentType="newPassword"
        autoComplete="new-password"
        onSubmitEditing={onSubmit}
      />
      <FormError message={error} />
      <Button title="حفظ كلمة المرور" icon="checkmark" onPress={onSubmit} loading={loading} />
    </View>
  );
}

const styles = StyleSheet.create({ form: { gap: spacing.md } });
