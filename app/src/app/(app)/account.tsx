import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BIO_MAX, USERNAME_HINT, USERNAME_RE } from '@/account/rules';
import { ApiError } from '@/api/client';
import { accountApi, UsernameStatus } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { FormError } from '@/components/FormError';
import { ProfileEditor } from '@/components/profile/ProfileEditor';
import { Screen } from '@/components/Screen';
import { errorMessage } from '@/i18n/errors';
import { alignRight, colors, radius, spacing } from '@/theme';

/** «الحساب» like Telegram: photo, cover, colour, first / last name, bio, username. */
export default function AccountScreen() {
  const { state, setUser } = useAuth();
  const me = state.status === 'signedIn' ? state.user : null;
  const [first, setFirst] = useState(me?.firstName ?? me?.displayName ?? '');
  const [last, setLast] = useState(me?.lastName ?? '');
  const [bio, setBio] = useState(me?.bio ?? '');
  const [username, setUsername] = useState(me?.username ?? '');
  const [status, setStatus] = useState<UsernameStatus | 'checking' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live check while typing (after a short pause).
  useEffect(() => {
    const u = username.trim();
    if (!me || u.toLowerCase() === me.username.toLowerCase()) return setStatus(null);
    if (!USERNAME_RE.test(u)) return setStatus('invalid');
    setStatus('checking');
    const t = setTimeout(() => {
      accountApi
        .usernameStatus(u)
        .then((r) => setStatus(r.status))
        .catch(() => setStatus(null));
    }, 400);
    return () => clearTimeout(t);
  }, [username, me]);

  if (!me) return null;

  async function save() {
    if (!first.trim()) return setError('أدخل اسمك الأول');
    if (status === 'invalid') return setError(USERNAME_HINT);
    if (status === 'taken') return setError('اسم المستخدم محجوز');
    setSaving(true);
    setError(null);
    try {
      let { user } = await accountApi.updateProfile({
        firstName: first.trim(),
        lastName: last.trim(),
        bio: bio.trim(),
      });
      if (username.trim().toLowerCase() !== me!.username.toLowerCase()) {
        ({ user } = await accountApi.changeUsername(username.trim()));
      }
      setUser(user);
      router.back();
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setSaving(false);
    }
  }

  const statusLine =
    status === 'checking'
      ? { text: 'جاري التحقق…', color: colors.textMuted }
      : status === 'available'
        ? { text: 'اسم المستخدم متاح', color: colors.success }
        : status === 'taken'
          ? { text: 'اسم المستخدم محجوز', color: colors.danger }
          : status === 'invalid'
            ? { text: USERNAME_HINT, color: colors.danger }
            : null;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={save} disabled={saving} hitSlop={10} accessibilityRole="button">
              <Text style={styles.save}>{saving ? '…' : 'حفظ'}</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <ProfileEditor me={me} onChange={setUser} />
        <View style={styles.card}>
          <Text style={styles.label}>اسمك</Text>
          <TextInput
            style={styles.input}
            value={first}
            onChangeText={setFirst}
            placeholder="الاسم الأول"
            placeholderTextColor={colors.textFaint}
            maxLength={40}
          />
          <View style={styles.sep} />
          <TextInput
            style={styles.input}
            value={last}
            onChangeText={setLast}
            placeholder="الاسم الأخير"
            placeholderTextColor={colors.textFaint}
            maxLength={40}
          />
        </View>

        <View style={styles.card}>
          <View style={styles.bioRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={bio}
              onChangeText={(t) => setBio(t.slice(0, BIO_MAX))}
              placeholder="النبذة"
              placeholderTextColor={colors.textFaint}
              multiline
              maxLength={BIO_MAX}
            />
            <Text style={styles.counter}>{BIO_MAX - bio.length}</Text>
          </View>
        </View>
        <Text style={styles.note}>بضع كلمات عنك.</Text>

        <View style={styles.card}>
          <Text style={styles.label}>اسم المستخدم</Text>
          <View style={styles.userRow}>
            <Ionicons name="at" size={20} color={colors.textMuted} />
            <TextInput
              style={[styles.input, styles.ltr]}
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={32}
            />
          </View>
        </View>
        {statusLine ? (
          <Text style={[styles.note, { color: statusLine.color }]}>{statusLine.text}</Text>
        ) : (
          <Text style={styles.note}>أصدقاؤك يبحثون عنك فيه، وتدخل فيه للتطبيق.</Text>
        )}

        <FormError message={error} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
  save: { color: colors.primaryLight, fontSize: 17, fontWeight: '700' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  label: { color: colors.primaryLight, fontSize: 14, fontWeight: '700', textAlign: alignRight, marginTop: spacing.xs },
  input: { color: colors.text, fontSize: 17, paddingVertical: spacing.sm, textAlign: 'right' },
  ltr: { flex: 1, textAlign: 'left', writingDirection: 'ltr' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  bioRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  counter: { color: colors.textMuted, fontSize: 15, paddingTop: spacing.sm },
  userRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  note: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: alignRight,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
  },
});
