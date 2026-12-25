import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { USERNAME_HINT, USERNAME_RE } from '@/account/rules';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorMessage } from '@/i18n/errors';
import { colors, spacing } from '@/theme';

/** Sign-up: name, username (friends search for it and you sign in with it), password. */
export default function RegisterScreen() {
  const { register } = useAuth();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function validate(): string | null {
    if (!firstName.trim()) return 'أدخل اسمك الأول';
    if (!USERNAME_RE.test(username.trim())) return USERNAME_HINT;
    if (password.length < 8) return 'كلمة المرور ٨ أحرف على الأقل';
    if (password !== confirm) return 'كلمتا المرور غير متطابقتين';
    return null;
  }

  async function onSubmit() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await register({
        firstName: firstName.trim(),
        lastName: lastName.trim() || undefined,
        username: username.trim(),
        password,
      });
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen scroll>
      <View style={styles.container}>
        <BrandHeader />
        <View style={styles.form}>
          <TextField
            icon="person"
            placeholder="الاسم الأول"
            value={firstName}
            onChangeText={setFirstName}
            autoCapitalize="words"
            maxLength={40}
          />
          <TextField
            icon="person-outline"
            placeholder="الاسم الأخير"
            value={lastName}
            onChangeText={setLastName}
            autoCapitalize="words"
            maxLength={40}
          />
          <TextField
            icon="at"
            placeholder="اسم المستخدم"
            value={username}
            onChangeText={setUsername}
            textContentType="username"
            autoComplete="username-new"
            autoCapitalize="none"
            maxLength={32}
          />
          <TextField
            icon="lock-closed"
            placeholder="كلمة المرور"
            value={password}
            onChangeText={setPassword}
            secure
            textContentType="newPassword"
            autoComplete="new-password"
          />
          <TextField
            icon="lock-closed"
            placeholder="تأكيد كلمة المرور"
            value={confirm}
            onChangeText={setConfirm}
            secure
            textContentType="newPassword"
            autoComplete="new-password"
            onSubmitEditing={onSubmit}
          />
          <FormError message={error} />
          <Button title="إنشاء حساب" icon="person-add-outline" onPress={onSubmit} loading={loading} />
        </View>
        <View style={styles.footer}>
          <Text style={styles.footerText}>عندك حساب؟</Text>
          <Link href="/login" style={styles.link}>
            تسجيل الدخول
          </Link>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  form: { gap: spacing.md },
  footer: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xs, marginTop: spacing.lg },
  footerText: { color: colors.textMuted, fontSize: 15 },
  link: { color: colors.primaryLight, fontSize: 15, fontWeight: '700' },
});
