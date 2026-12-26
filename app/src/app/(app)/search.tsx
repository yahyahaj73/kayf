import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ApiError } from '@/api/client';
import { PublicUser, Relation, socialApi } from '@/api/endpoints';
import { VerifiedName } from '@/components/VerifiedName';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { FormError } from '@/components/FormError';
import { FriendRequests } from '@/components/FriendRequests';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorMessage } from '@/i18n/errors';
import { colors, radius, spacing } from '@/theme';

type Result = (PublicUser & { relation: Relation }) | null | undefined; // undefined = not searched yet

const relationLabel: Record<Relation, string> = {
  none: 'إضافة صديق',
  outgoing: 'تم إرسال الطلب',
  incoming: 'قبول طلبه',
  friend: 'محادثة',
  blocked: 'محظور',
};

/** «إضافة صديق», like Snapchat's: exact username search (no suggestions), then the requests. */
export default function SearchScreen() {
  const { u } = useLocalSearchParams<{ u?: string }>();
  const [username, setUsername] = useState(u ?? '');
  const [result, setResult] = useState<Result>(undefined);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(0);

  // Opened from a forwarded message's name: search at once.
  useEffect(() => {
    if (u) void onSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [u]);

  async function onSearch() {
    const name = username.trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9_.]{3,32}$/.test(name)) {
      setError('اكتب اسم المستخدم كاملاً بالضبط');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setResult((await socialApi.search(name)).user);
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setLoading(false);
    }
  }

  async function onAdd() {
    if (!result) return;
    if (result.relation === 'friend') return router.push(`/chat/${result.id}`);
    setBusy(true);
    try {
      const { relation } = await socialApi.sendRequest(result.id);
      setResult({ ...result, relation });
      setSent((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setBusy(false);
    }
  }

  const canAdd = result?.relation === 'none' || result?.relation === 'incoming';

  return (
    <Screen edges={['bottom']}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <View style={styles.form}>
          <TextField
            icon="search"
            placeholder="اسم المستخدم بالضبط، مثل Ahmed123"
            value={username}
            onChangeText={(t) => {
              setUsername(t);
              setResult(undefined);
            }}
            returnKeyType="search"
            onSubmitEditing={onSearch}
          />
          <Button title="بحث" icon="search" onPress={onSearch} loading={loading} />
          <FormError message={error} />
        </View>

        {result === null && <Text style={styles.notFound}>ما فيه مستخدم بهذا الاسم</Text>}

        {result && (
          <View style={styles.card}>
            <Avatar name={result.displayName} size={64} id={result.id} v={result.avatarV} color={result.color} />
            <VerifiedName name={result.displayName} badge={result.badge} style={styles.name} size={22} moving />
            <Text style={styles.username}>@{result.username}</Text>
            <Button
              title={relationLabel[result.relation]}
              icon={result.relation === 'friend' ? 'chatbubble-ellipses' : canAdd ? 'person-add' : undefined}
              variant={canAdd || result.relation === 'friend' ? 'primary' : 'secondary'}
              disabled={!canAdd && result.relation !== 'friend'}
              loading={busy}
              onPress={onAdd}
              style={styles.action}
            />
          </View>
        )}

        <FriendRequests version={sent} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  notFound: { color: colors.textMuted, textAlign: 'center', marginTop: spacing.xl, fontSize: 16 },
  card: {
    marginTop: spacing.xl,
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  name: { color: colors.text, fontSize: 20, fontWeight: '700', marginTop: spacing.sm },
  username: { color: colors.textMuted, fontSize: 15, writingDirection: 'ltr' },
  action: { alignSelf: 'stretch', marginTop: spacing.md },
});
