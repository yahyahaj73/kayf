import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { accountApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { useChatEngine } from '@/chat/ChatProvider';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorMessage } from '@/i18n/errors';
import { confirm } from '@/lib/confirm';
import { alignRight, colors, spacing } from '@/theme';

/**
 * «حذف حسابي»: final, immediate, after the password. The server deletes the
 * account and everything tied to it; this phone's chats and files go too.
 * Friends keep their copy of the chat, marked «الحساب محذوف».
 */
export default function DeleteAccountScreen() {
  const { logout } = useAuth();
  const engine = useChatEngine();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onDelete() {
    if (!password) return setError('اكتب كلمة المرور');
    const ok = await confirm('حذف حسابي', 'نهائي وما يتراجع عنه.', [
      { label: 'حذف نهائياً', value: 'yes', destructive: true },
    ]);
    if (ok !== 'yes') return;
    setBusy(true);
    setError(null);
    try {
      await accountApi.deleteAccount(password);
      await engine?.wipeLocal().catch(() => undefined);
      await logout();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      setError(code === 'INVALID_CREDENTIALS' ? 'كلمة المرور غير صحيحة' : errorMessage(code));
      setBusy(false);
    } finally {
      setPassword('');
    }
  }

  return (
    <Screen scroll>
      <View style={styles.body}>
        <Text style={styles.text}>يتحذف حسابك ورسائلك وملفاتك نهائياً.</Text>
        <TextField
          icon="lock-closed"
          placeholder="كلمة المرور"
          value={password}
          onChangeText={setPassword}
          secure
          textContentType="password"
          autoComplete="current-password"
          onSubmitEditing={onDelete}
        />
        <FormError message={error} />
        <Button title="حذف حسابي" icon="trash-outline" variant="danger" onPress={onDelete} loading={busy} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingTop: spacing.lg },
  text: { color: colors.textMuted, fontSize: 15, textAlign: alignRight },
});
