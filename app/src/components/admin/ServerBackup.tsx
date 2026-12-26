import { useState } from 'react';
import { Linking, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiError } from '@/api/client';
import { adminApi } from '@/api/endpoints';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { API_URL } from '@/config';
import { alignRight, colors, radius, spacing } from '@/theme';

/**
 * لوحة التحكم: the whole server in one file, encrypted to the owner's own key
 * (only his key file + password open it).
 */
export function ServerBackup() {
  const [open, setOpen] = useState(true);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function make() {
    setBusy(true);
    setMessage(null);
    try {
      const url = API_URL + (await adminApi.serverBackup(password)).path;
      setPassword('');
      setOpen(false);
      if (Platform.OS === 'web') window.location.assign(url);
      else await Linking.openURL(url);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setMessage(
        code === 'INVALID_CREDENTIALS'
          ? 'كلمة المرور غير صحيحة'
          : code === 'BACKUP_OFF'
            ? 'مفتاح النسخ مو مضاف في السيرفر'
            : code === 'RATE_LIMITED'
              ? 'محاولات كثيرة، حاول بعد ساعة'
              : 'تعذّر، حاول مرة ثانية',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>اكتب كلمة مرور حسابك وينزل لك ملف مشفّر. ما يفتحه إلا ملف مفتاحك.</Text>
      {open ? (
        <>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="كلمة مرور حسابك"
            placeholderTextColor={colors.textFaint}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={128}
          />
          <FormError message={message} />
          <Button title="تنزيل" icon="download-outline" onPress={make} loading={busy} disabled={!password} />
        </>
      ) : (
        <Button title="نسخة احتياطية مشفّرة" icon="shield-checkmark" variant="secondary" onPress={() => setOpen(true)} />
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
  input: {
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    textAlign: 'right',
  },
});
