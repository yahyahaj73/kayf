import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, useFocusEffect } from 'expo-router';
import { AdminRelease, adminReleasesApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { ReleaseActionContext, ReleaseActions } from '@/components/updates/ReleaseActions';
import { ReleaseCard } from '@/components/updates/ReleaseCard';
import { isOldApp } from '@/updates/old-app';
import { installedVersionCode } from '@/updates/useAppUpdate';
import { confirm, notice } from '@/lib/confirm';
import { colors, radius, spacing } from '@/theme';

const errorText: Record<string, string> = {
  RELEASE_FILE_DELETED: 'ملف هذه النسخة محذوف لتوفير المساحة، فلا يمكن نشرها.',
  OLDER_THAN_PUBLISHED: 'لا يمكن نشر نسخة أقدم من المنشورة حالياً.',
  WITHDRAW_FIRST: 'أوقف النسخة المنشورة قبل حذفها.',
  RELEASE_NOT_SIGNED: 'هذه النسخة غير موقّعة، فلا يمكن نشرها.',
  NOT_ARCHIVED: 'هذه النسخة ليست في الأرشيف.',
};

const editable = (r: AdminRelease) => r.status === 'draft' || r.status === 'testing';

/**
 * Owner only: every build from GitHub arrives here as "new". Nothing reaches
 * members until the owner publishes it as optional or forced.
 */
export default function AppUpdatesScreen() {
  const { state } = useAuth();
  const [releases, setReleases] = useState<AdminRelease[]>([]);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<'archive' | 'old' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setReleases((await adminReleasesApi.list()).releases);
    } catch {
      /* pull to retry */
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (state.status !== 'signedIn' || state.user.role !== 'owner') return <Redirect href="/" />;

  async function run(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      await load();
      if (done) notice(done);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      notice('تعذّر التنفيذ', errorText[code] ?? 'حاول مرة أخرى');
    }
  }

  async function publish(r: AdminRelease, mandatory: boolean) {
    const ok = await confirm(
      mandatory ? 'نشر إجباري' : 'نشر اختياري',
      mandatory
        ? `ستصل النسخة ${r.versionCode} لكل الأعضاء، ولن يستطيع أحد استخدام التطبيق قبل التحديث.`
        : `ستصل النسخة ${r.versionCode} لكل الأعضاء كاقتراح يمكن تأجيله.`,
      [{ label: 'نشر', value: 'yes', destructive: mandatory }],
    );
    if (ok === 'yes') await run(() => adminReleasesApi.publish(r.id, mandatory, notes[r.id] ?? r.notes), 'تم النشر');
  }

  // Newest first, whatever the state.
  const newestFirst = (a: AdminRelease, b: AdminRelease) => b.versionCode - a.versionCode;
  const current = releases.find((r) => r.status === 'published');
  const rest = releases.filter((r) => r !== current).sort(newestFirst);
  const old = rest.filter(isOldApp);
  const waiting = rest.filter((r) => !isOldApp(r) && editable(r));
  const archive = rest.filter((r) => !isOldApp(r) && !editable(r));
  const mine = installedVersionCode();

  const ctx: ReleaseActionContext = {
    run,
    publish,
    restoreBlocker: (r) => {
      if (!r.signed) return 'غير موقّعة، لا يمكن استعادتها.';
      if (!r.hasFile) return 'ملفها محذوف لتوفير المساحة، لا يمكن استعادتها.';
      if (current && r.versionCode <= current.versionCode) return 'أقدم من المنشورة حالياً، وأندرويد لا يثبّت نسخة أقدم.';
      return null;
    },
  };

  const card = (r: AdminRelease) => (
    <ReleaseCard
      key={r.id}
      r={r}
      notes={notes[r.id]}
      onNotes={editable(r) && !isOldApp(r) ? (t) => setNotes((n) => ({ ...n, [r.id]: t })) : undefined}
    >
      <ReleaseActions r={r} ctx={ctx} />
    </ReleaseCard>
  );

  const folded = (key: 'archive' | 'old', title: string, list: AdminRelease[]) =>
    list.length ? (
      <>
        <Pressable
          style={styles.folded}
          onPress={() => setOpen((v) => (v === key ? null : key))}
          accessibilityRole="button"
          accessibilityState={{ expanded: open === key }}
        >
          <Ionicons name="archive-outline" size={24} color={colors.primaryLight} />
          <View style={{ flex: 1 }}>
            <Text style={styles.foldedTitle}>
              {title} ({list.length})
            </Text>
            <Text style={styles.foldedHint}>{open === key ? 'اضغط لإخفائها' : 'اضغط لعرضها'}</Text>
          </View>
          <Ionicons name={open === key ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
        </Pressable>
        {open === key ? list.map(card) : null}
      </>
    ) : null;

  return (
    <Screen edges={['bottom']}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primaryLight} />}
      >
        {mine ? <Text style={styles.mine}>نسختك: {mine}</Text> : null}
        <Text style={styles.section}>منشورة الآن</Text>
        {current ? card(current) : <Text style={styles.empty}>ما فيه نسخة منشورة</Text>}
        <Text style={styles.section}>جديدة، تنتظر نشرك</Text>
        {waiting.length ? waiting.map(card) : <Text style={styles.empty}>ما فيه نسخ جديدة</Text>}
        <View style={{ height: spacing.md }} />
        {folded('archive', 'النسخ المؤرشفة', archive)}
        {folded('old', 'نسخ التطبيق القديم', old)}
        {releases.length === 0 && !loading && (
          <EmptyState
            icon="cloud-upload-outline"
            title="لا توجد نسخ بعد"
            text="كل نسخة يبنيها GitHub تظهر هنا تلقائياً."
          />
        )}
        <Text style={styles.footer}>
          الخادم يحتفظ بملفات آخر نسختين فقط (والمنشورة دائماً) ويحذف الأقدم تلقائياً لتوفير المساحة.
        </Text>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  mine: { color: colors.primaryLight, fontSize: 16, fontWeight: '700', marginTop: spacing.sm },
  folded: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  foldedTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  foldedHint: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  section: {
    color: colors.textMuted,
    fontSize: 14,
    fontWeight: '700',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  empty: { color: colors.textFaint, fontSize: 14, marginBottom: spacing.sm },
  footer: { color: colors.textFaint, fontSize: 12, textAlign: 'center', marginVertical: spacing.lg },
});
