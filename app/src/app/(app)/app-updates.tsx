import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, useFocusEffect } from 'expo-router';
import { AdminRelease, adminReleasesApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { Screen } from '@/components/Screen';
import { ReleaseActionContext, ReleaseActions } from '@/components/updates/ReleaseActions';
import { ReleaseCard } from '@/components/updates/ReleaseCard';
import { confirm, notice } from '@/lib/confirm';
import { colors, spacing } from '@/theme';

const errorText: Record<string, string> = {
  RELEASE_FILE_DELETED: 'ملف هذه النسخة محذوف لتوفير المساحة، فلا يمكن نشرها.',
  OLDER_THAN_PUBLISHED: 'لا يمكن نشر نسخة أقدم من المنشورة حالياً.',
  WITHDRAW_FIRST: 'أوقف النسخة المنشورة قبل حذفها.',
  RELEASE_NOT_SIGNED: 'هذه النسخة غير موقّعة، فلا يمكن نشرها.',
  NOT_ARCHIVED: 'هذه النسخة ليست في الأرشيف.',
};

/**
 * Owner only: every build from GitHub arrives here as "new". Nothing reaches
 * members until the owner publishes it as optional or forced.
 */
export default function AppUpdatesScreen() {
  const { state } = useAuth();
  const [releases, setReleases] = useState<AdminRelease[]>([]);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showArchive, setShowArchive] = useState(false);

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
        ? `ستصل النسخة ${r.versionName} لكل الأعضاء، ولن يستطيع أحد استخدام التطبيق قبل التحديث.`
        : `ستصل النسخة ${r.versionName} لكل الأعضاء كاقتراح يمكن تأجيله.`,
      [{ label: 'نشر', value: 'yes', destructive: mandatory }],
    );
    if (ok === 'yes') await run(() => adminReleasesApi.publish(r.id, mandatory, notes[r.id] ?? r.notes), 'تم النشر');
  }

  // Newest first, whatever the state.
  const newestFirst = (a: AdminRelease, b: AdminRelease) => b.versionCode - a.versionCode;
  const active = releases.filter((r) => ['draft', 'testing', 'published'].includes(r.status)).sort(newestFirst);
  const older = releases.filter((r) => r.status === 'archived' || r.status === 'withdrawn').sort(newestFirst);
  const current = releases.find((r) => r.status === 'published');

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

  const editable = (r: AdminRelease) => r.status === 'draft' || r.status === 'testing';

  return (
    <Screen edges={['bottom']}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.primaryLight} />}
      >
        <Text style={styles.section}>النسخ (الأحدث أولاً)</Text>
        {active.length === 0 && <Text style={styles.empty}>لا توجد نسخ</Text>}
        {active.map((r) => (
          <ReleaseCard
            key={r.id}
            r={r}
            notes={notes[r.id]}
            onNotes={editable(r) ? (t) => setNotes((n) => ({ ...n, [r.id]: t })) : undefined}
          >
            <ReleaseActions r={r} ctx={ctx} />
          </ReleaseCard>
        ))}

        <Pressable
          style={styles.archiveHeader}
          onPress={() => setShowArchive((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: showArchive }}
        >
          <Text style={styles.sectionInline}>المؤرشفة ({older.length})</Text>
          <Ionicons name={showArchive ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
        </Pressable>
        {showArchive && older.length === 0 && <Text style={styles.empty}>لا شيء</Text>}
        {showArchive &&
          older.map((r) => (
            <ReleaseCard key={r.id} r={r}>
              <ReleaseActions r={r} ctx={ctx} />
            </ReleaseCard>
          ))}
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
  archiveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    paddingVertical: spacing.xs,
  },
  sectionInline: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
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
