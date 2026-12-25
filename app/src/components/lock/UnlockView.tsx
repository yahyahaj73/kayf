import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { accountApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { chatLock, checkBiometric, checkCode, LockConfig, readLock } from '@/security/chat-lock';
import { colors, font, spacing } from '@/theme';
import { LockSetup } from './LockSetup';

const wait = (ms: number) =>
  ms >= 60_000 ? `انتظر ${Math.ceil(ms / 60_000)} دقيقة وحاول` : `انتظر ${Math.ceil(ms / 1000)} ثانية وحاول`;

/** In front of a locked chat: fingerprint, code, or (forgotten / a new phone) the account's password. */
export function UnlockView({
  onUnlocked = chatLock.unlock,
  back = true,
}: {
  onUnlocked?: () => void;
  /** False when the screen has its own back button. */
  back?: boolean;
}) {
  const { state } = useAuth();
  const me = state.status === 'signedIn' ? state.user.id : '';
  const [config, setConfig] = useState<LockConfig | null | undefined>(undefined);
  const [text, setText] = useState('');
  const [byPassword, setByPassword] = useState(false);
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const asked = useRef(false);

  async function bio() {
    if (await checkBiometric()) onUnlocked();
  }

  useEffect(() => {
    void readLock(me).then((c) => {
      setConfig(c);
      if (!c)
        setByPassword(true); // this phone doesn't know how yet
      else if (c.bio && !asked.current) {
        asked.current = true;
        void bio();
      }
    });
  }, [me]);

  async function submit() {
    if (!text || busy) return;
    setBusy(true);
    setError('');
    try {
      if (byPassword) {
        if ((await accountApi.checkPassword(text)).right) setSetup(true);
        else setError('كلمة المرور غير صحيحة');
      } else {
        const a = await checkCode(me, text);
        if (a.right) return onUnlocked();
        setError(a.waitMs ? `الرمز غلط مرات كثيرة. ${wait(a.waitMs)}` : 'الرمز غير صحيح');
      }
      setText('');
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'RATE_LIMITED'
          ? 'محاولات كثيرة، انتظر ربع ساعة وحاول'
          : 'تأكد من الإنترنت وحاول مرة ثانية',
      );
    } finally {
      setBusy(false);
    }
  }

  const field = byPassword || !!config?.hash;
  return (
    <Screen scroll>
      {back ? (
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          hitSlop={12}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="رجوع"
        >
          <Ionicons name="chevron-forward" size={28} color={colors.text} />
        </Pressable>
      ) : null}
      <View style={styles.body}>
        <Ionicons name="lock-closed" size={60} color={colors.primaryLight} />
        <Text style={styles.title}>محادثة مقفلة</Text>
        {config === undefined ? (
          <ActivityIndicator color={colors.primaryLight} />
        ) : (
          <>
            {byPassword ? (
              <Text style={styles.text}>
                {config
                  ? 'حط كلمة مرور حسابك في كيف، وبعدها سوِّ رمز جديد. رسايلك ما تضيع.'
                  : 'هذا الجوال ما فيه رمز للمحادثات المقفلة. حط كلمة مرور حسابك وسوِّ واحد.'}
              </Text>
            ) : null}
            {field ? (
              <TextField
                icon={byPassword ? 'lock-closed' : 'keypad'}
                secure
                value={text}
                onChangeText={setText}
                placeholder={byPassword ? 'كلمة مرور الحساب' : 'الرمز السري'}
                onSubmitEditing={submit}
                autoComplete="off"
                accessibilityLabel={byPassword ? 'كلمة مرور الحساب' : 'الرمز السري'}
              />
            ) : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            {field ? <Button title="فتح" onPress={submit} loading={busy} disabled={!text} style={styles.wide} /> : null}
            {config?.bio && !byPassword ? (
              <Button
                title="فتح بالبصمة"
                icon="finger-print"
                variant={config.hash ? 'secondary' : 'primary'}
                onPress={bio}
                style={styles.wide}
              />
            ) : null}
            {config ? (
              <Pressable
                onPress={() => {
                  setByPassword(!byPassword);
                  setText('');
                  setError('');
                }}
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={styles.link}>
                  {byPassword ? 'رجوع' : config.hash ? 'نسيت الرمز؟' : 'البصمة ما تشتغل؟'}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>
      <LockSetup
        visible={setup}
        onClose={() => setSetup(false)}
        onDone={() => {
          setSetup(false);
          onUnlocked();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { alignSelf: 'flex-start', padding: 4 },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  title: { ...font.title, color: colors.text },
  text: { color: colors.textMuted, fontSize: 15, textAlign: 'center', lineHeight: 23 },
  error: { color: colors.warning, fontSize: 14, textAlign: 'center' },
  wide: { alignSelf: 'stretch' },
  link: { color: colors.primaryLight, fontSize: 15, fontWeight: '600', padding: spacing.sm },
});
