import { ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { AdminRelease } from '@/api/endpoints';
import { alignRight, colors, radius, spacing } from '@/theme';

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ar-SA', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

const badge = (r: AdminRelease) =>
  r.status === 'published'
    ? r.mandatory
      ? 'منشورة · إجبارية'
      : 'منشورة · اختيارية'
    : r.status === 'testing'
      ? 'تجريبية · لك فقط'
      : r.status === 'withdrawn'
        ? 'موقوفة'
        : r.status === 'archived'
          ? 'مؤرشفة'
          : 'جديدة';

/** One build in «تحديثات التطبيق»: version, size, signature, notes and its buttons. */
export function ReleaseCard({
  r,
  children,
  notes,
  onNotes,
}: {
  r: AdminRelease;
  children: ReactNode;
  /** Set to make the release notes editable (before publishing). */
  notes?: string;
  onNotes?: (text: string) => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={styles.version}>{r.versionName}</Text>
        <Text style={[styles.badge, r.status === 'published' && { color: colors.success }]}>{badge(r)}</Text>
      </View>
      <Text style={styles.meta}>
        بناء {r.versionCode} · {mb(r.sizeBytes)} · {date(r.createdAt)}
        {!r.hasFile ? ' · الملف محذوف' : ''}
      </Text>
      <Text style={styles.meta}>
        {r.signed ? 'موقّعة من GitHub ✓' : 'غير موقّعة (قديمة) — لا يمكن نشرها'}
        {r.ownerVerifiedAt ? ' · جرّبتها على جوالك ✓' : ''}
      </Text>
      <Text style={styles.hash}>SHA-256: {r.sha256.slice(0, 16)}…</Text>
      {onNotes ? (
        <TextInput
          style={styles.notesInput}
          placeholder="ملاحظات التحديث تظهر للأعضاء (اختياري)"
          placeholderTextColor={colors.textFaint}
          multiline
          value={notes ?? r.notes}
          onChangeText={onNotes}
        />
      ) : r.notes ? (
        <Text style={styles.notes}>{r.notes}</Text>
      ) : null}
      <View style={styles.actions}>{children}</View>
    </View>
  );
}

export const releaseStyles = StyleSheet.create({
  flex: { flex: 1, minWidth: 130 },
  full: { width: '100%' },
  hint: { width: '100%', color: colors.textMuted, fontSize: 13, textAlign: alignRight, lineHeight: 20 },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  version: { color: colors.text, fontSize: 18, fontWeight: '700' },
  badge: { color: colors.primaryLight, fontSize: 13, fontWeight: '700' },
  meta: { color: colors.textMuted, fontSize: 13 },
  hash: { color: colors.textFaint, fontSize: 11, writingDirection: 'ltr' },
  notes: { color: colors.text, fontSize: 14, lineHeight: 22 },
  notesInput: {
    color: colors.text,
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    padding: spacing.sm,
    minHeight: 60,
    textAlignVertical: 'top',
  },
  actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
