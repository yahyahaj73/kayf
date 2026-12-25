import { useCallback, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { AdminUser, MemberStatus, adminApi } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { Avatar } from '@/components/Avatar';
import { TempPasswordSheet } from '@/components/admin/TempPasswordSheet';
import { CallsUsage } from '@/components/admin/CallsUsage';
import { ServerBackup } from '@/components/admin/ServerBackup';
import { StorageUsage } from '@/components/admin/StorageUsage';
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
  const [tempFor, setTempFor] = useState<AdminUser | null>(null);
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

  async function memberActions(user: AdminUser) {
    const choices: Choice<string>[] =
      user.status === 'active'
        ? [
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
      <StorageUsage />
      <ServerBackup />
      <CallsUsage />
      <Button
        title="مكتبة الأصوات"
        variant="secondary"
        icon="musical-notes"
        onPress={() => router.push('/sounds-library')}
        style={{ marginBottom: spacing.md }}
      />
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

      <FlatList
        data={users}
        keyExtractor={(u) => u.id}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primaryLight} />}
        contentContainerStyle={{ flexGrow: 1, gap: spacing.sm }}
        ListEmptyComponent={loading ? undefined : <EmptyState icon="checkmark-done-outline" title="لا يوجد شيء هنا" />}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.row}>
              <Avatar name={item.displayName} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.displayName}</Text>
                <Text style={styles.username}>@{item.username}</Text>
                <Text style={styles.meta}>
                  {statusLabel[item.status]} · {formatDate(item.createdAt)}
                  {item.locked ? ' · مقفل مؤقتاً' : ''}
                </Text>
              </View>
            </View>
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
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  username: { color: colors.textMuted, fontSize: 13, marginTop: 2, writingDirection: 'ltr' },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 4 },
  actions: { flexDirection: 'row', gap: spacing.sm },
});
