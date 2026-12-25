import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorMessage } from '@/i18n/errors';
import { spacing } from '@/theme';

export default function LoginScreen() {
  const { login, other, switchAccount } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  /** «التحقق بخطوتين»: asked after the password (with the hint, if any). */
  const [twoStep, setTwoStep] = useState<{ hint: string } | null>(null);
  const [second, setSecond] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit() {
    if (!username.trim() || !password) {
      setError('أدخل اسم المستخدم وكلمة المرور');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await login(username.trim(), password, twoStep ? second : undefined);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      if (code === 'TWO_STEP_REQUIRED') {
        setTwoStep({ hint: String((e as ApiError).extra.hint ?? '') });
        return;
      }
      if (code === 'ACCOUNT_PENDING') {
        router.push({ pathname: '/pending', params: { username: username.trim() } });
      } else {
        setError(errorMessage(code));
      }
    } finally {
      setSecond('');
      setLoading(false);
    }
  }

  return (
    <Screen scroll>
      <View style={styles.container}>
        <BrandHeader />
        {DemoBanner && (
          <DemoBanner
            onPick={(u, p) => {
              setUsername(u);
              setPassword(p);
              setError(null);
            }}
          />
        )}
        <View style={styles.form}>
          <TextField
            icon="person"
            placeholder="اسم المستخدم"
            value={username}
            onChangeText={setUsername}
            textContentType="username"
            autoComplete="username"
            returnKeyType="next"
          />
          <TextField
            icon="lock-closed"
            placeholder="كلمة المرور"
            value={password}
            onChangeText={setPassword}
            secure
            textContentType="password"
            autoComplete="current-password"
            returnKeyType="go"
            onSubmitEditing={onSubmit}
          />
          {twoStep && (
            <TextField
              icon="key"
              placeholder={twoStep.hint ? `كلمة المرور الإضافية (تلميح: ${twoStep.hint})` : 'كلمة المرور الإضافية'}
              value={second}
              onChangeText={setSecond}
              secure
              autoFocus
              returnKeyType="go"
              onSubmitEditing={onSubmit}
            />
          )}
          <FormError message={error} />
          <Button title="دخول" icon="log-in-outline" onPress={onSubmit} loading={loading} />
        </View>
        <Button
          title="إنشاء حساب"
          icon="person-add-outline"
          variant="secondary"
          onPress={() => router.push('/register')}
          style={styles.register}
        />
        {other && (
          <Button
            title={`رجوع إلى ${other.displayName}`}
            icon="arrow-undo-outline"
            variant="ghost"
            onPress={() => void switchAccount()}
          />
        )}
      </View>
    </Screen>
  );
}

// Offline demo only; the branch is removed from real builds at compile time.
const DemoBanner: typeof import('@/components/DemoBanner').DemoBanner | null =
  process.env.EXPO_PUBLIC_DEMO === '1' ? require('@/components/DemoBanner').DemoBanner : null;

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
  register: { marginTop: spacing.lg },
});
