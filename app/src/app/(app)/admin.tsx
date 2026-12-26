import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, useFocusEffect } from 'expo-router';
import { AdminUser, MemberStatus, adminApi, libraryApi } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { VerifiedName } from '@/components/VerifiedName';
import { BadgeSheet } from '@/components/admin/BadgeSheet';
import { DeviceRefs } from '@/components/admin/DeviceRefs';
import { TempPasswordSheet } from '@/components/admin/TempPasswordSheet';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { Choice, confirm, notice } from '@/lib/confirm';
import { colors, radius, spacing } from '@/theme';

type Filter = 'pending' | 'active' | 'suspended';

const TABS: { key: Filter; label: string }[] = [
  { key: 'active', label: 'الأعضاء' },
  { key: 'suspended', label: 'الموقوفون' },
  { key: 'pending', label: 'طلبات قديمة' },
];

const statusLabel: Record<MemberStatus, string> = {
  pending: 'بانتظار الموافقة',
  active: 'نشط',
  rejected: 'مرفوض',
  suspended: 'موقوف',
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('ar-SA', { year: 'numeric', month: 'short', day: 'numeric' });

/** Owner control panel. Shows usernames and dates only; passwords are never visible. */
export default function AdminScreen() {
  const { state } = useAuth();
  const [filter, setFilter] = useState<Filter>('active');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [tempFor, setTempFor] = useState<AdminUser | null>(null);
  const [badgeFor, setBadgeFor] = useState<AdminUser | null>(null);
  const [twoStepFor, setTwoStepFor] = useState<AdminUser | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setUsers((await adminApi.users(filter)).users);
    } catch {
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (state.status !== 'signedIn' || state.user.role !== 'owner') return <Redirect href="/" />;

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      await load();
    } catch {
      notice('تعذر تنفيذ الإجراء');
    }
  }

  // Name, username, or a reference number (with or without the space).
  const term = q.trim().toLowerCase().replace(/^@/, '');
  const digits = term.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\s/g, '');
  const shown = !term
    ? users
    : users.filter(
        (u) =>
          u.displayName.toLowerCase().includes(term) ||
          u.username.toLowerCase().includes(term) ||
          (/^\d{3,}$/.test(digits) && u.devices?.some((d) => String(d.ref).startsWith(digits))),
      );

  /** A whole number that isn't in this list: a suspended or deleted account. */
  async function findRef() {
    if (!/^\d{8}$/.test(digits) || shown.length) return;
    const { found } = await adminApi.findRef(Number(digits)).catch(() => ({ found: null }));
    notice(
      found ? `@${found.username}` : 'ما لقينا هذا الآيدي',
      found ? (found.deleted ? 'الحساب محذوف' : 'الحساب في قائمة ثانية (الموقوفون)') : undefined,
    );
  }

  async function memberActions(user: AdminUser) {
    const choices: Choice<string>[] =
      user.status === 'active'
        ? [
            { label: user.badge ? 'علامة التوثيق' : 'توثيق الحساب', value: 'badge' },
            { label: 'كلمة مرور مؤقتة', value: 'temp' },
            { label: 'كلمة إضافية بديلة (التحقق بخطوتين)', value: 'twostep' },
            { label: 'إيقاف الحساب', value: 'suspend', destructive: true },
            { label: 'حذف الحساب', value: 'delete', destructive: true },
          ]
        : [
            { label: 'إعادة التفعيل', value: 'unsuspend' },
            { label: 'حذف الحساب', value: 'delete', destructive: true },
          ];
    const choice = await confirm(user.displayName, `@${user.username}`, choices);
    if (choice === 'badge') return setBadgeFor(user);
    if (choice === 'temp') return setTempFor(user);
    if (choice === 'twostep') return setTwoStepFor(user);
    if (choice === 'suspend') return run(() => adminApi.suspend(user.id));
    if (choice === 'unsuspend') return run(() => adminApi.unsuspend(user.id));
    if (choice === 'delete') {
      const sure = await confirm('حذف نهائي', `حذف @${user.username} نهائياً؟ لا يمكن التراجع.`, [
        { label: 'حذف', value: 'yes', destructive: true },
      ]);
      if (sure === 'yes') return run(() => adminApi.remove(user.id));
    }
  }

  return (
    <Screen edges={['bottom']}>
      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Pressable
            key={t.key}
            onPress={() => setFilter(t.key)}
            style={[styles.tab, filter === t.key && styles.tabActive]}
          >
            <Text style={[styles.tabText, filter === t.key && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          onSubmitEditing={findRef}
          placeholder="بحث بالاسم أو اليوزر أو الآيدي"
          placeholderTextColor={colors.textFaint}
          style={styles.searchInput}
          autoCapitalize="none"
          returnKeyType="search"
        />
      </View>

      <FlatList
        data={shown}
        keyExtractor={(u) => u.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primaryLight} />}
        contentContainerStyle={{ flexGrow: 1, gap: spacing.sm }}
        ListEmptyComponent={loading ? undefined : <EmptyState icon="checkmark-done-outline" title="لا يوجد شيء هنا" />}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.row}>
              <Avatar name={item.displayName} />
              <View style={{ flex: 1 }}>
                <VerifiedName name={item.displayName} badge={item.badge} style={styles.name} />
                <Text style={styles.username}>@{item.username}</Text>
                <Text style={styles.meta}>
                  {statusLabel[item.status]} · {formatDate(item.createdAt)}
                  {item.locked ? ' · مقفل مؤقتاً' : ''}
                </Text>
              </View>
            </View>
            <DeviceRefs devices={item.devices ?? []} />
            {item.status === 'pending' ? (
              <View style={styles.actions}>
                <Button
                  title="موافقة"
                  icon="checkmark"
                  onPress={() => run(() => adminApi.approve(item.id))}
                  style={{ flex: 1 }}
                />
                <Button
                  title="رفض"
                  variant="danger"
                  onPress={() => run(() => adminApi.reject(item.id))}
                  style={{ flex: 1 }}
                />
              </View>
            ) : (
              <Button title="إدارة" variant="secondary" icon="options" onPress={() => memberActions(item)} />
            )}
          </View>
        )}
      />
      <BadgeSheet
        user={badgeFor}
        onClose={() => setBadgeFor(null)}
        onSave={(verified, emoji) => {
          const id = badgeFor!.id;
          setBadgeFor(null);
          void run(() => libraryApi.badge(id, verified, emoji));
        }}
      />
      <TempPasswordSheet user={tempFor} onClose={() => setTempFor(null)} />
      <TempPasswordSheet user={twoStepFor} onClose={() => setTwoStepFor(null)} twoStep />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: spacing.md,
  },
  tab: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.sm, alignItems: 'center' },
  tabActive: { backgroundColor: colors.primary },
  tabText: { color: colors.textMuted, fontSize: 15, fontWeight: '600' },
  tabTextActive: { color: colors.text },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, height: 44, textAlign: 'right' },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  username: { color: colors.textMuted, fontSize: 13, marginTop: 2, writingDirection: 'ltr' },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 4 },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
