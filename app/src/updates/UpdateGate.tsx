import { ReactNode, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/Button';
import { colors, radius, spacing } from '@/theme';
import { useAppUpdate } from './useAppUpdate';

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * Shows "update available" on top of the app.
 * - Optional: a card with «تحديث الآن» and «لاحقاً», shown on every app open.
 * - Mandatory: a full screen that cannot be dismissed.
 */
export function UpdateGate({ children }: { children: ReactNode }) {
  const { state, enabled, start, later, openLink, openPermissionSettings, retry } = useAppUpdate();
  const { phase, release, mandatory, testing, progress, error, dismissed } = state;
  const { state: auth } = useAuth();
  const [ownerLogin, setOwnerLogin] = useState(false);

  // A forced screen while signed out would hide the login: let the owner sign
  // in. Members who sign in are still refused by the server (426).
  const show =
    enabled && release && phase !== 'idle' && !dismissed && !(mandatory && ownerLogin && auth.status === 'signedOut');
  if (!show || !release) return <>{children}</>;

  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.written / progress.total) * 100)) : 0;

  const body = (
    <View style={styles.card}>
      <View style={styles.iconWrap}>
        <Ionicons name="cloud-download" size={40} color={colors.primaryLight} />
      </View>
      <Text style={styles.title}>
        {testing ? 'نسخة تجريبية (للمالك فقط)' : mandatory ? 'تحديث إجباري' : 'تحديث متوفر'}
      </Text>
      <Text style={styles.meta}>
        الإصدار {release.versionName} · {mb(release.sizeBytes)}
      </Text>
      {mandatory && <Text style={styles.warn}>هذه النسخة مطلوبة لمتابعة استخدام التطبيق.</Text>}
      {!!release.notes && (
        <ScrollView style={styles.notesBox}>
          <Text style={styles.notes}>{release.notes}</Text>
        </ScrollView>
      )}

      {(phase === 'downloading' || phase === 'paused' || phase === 'verifying') && (
        <View style={styles.progressWrap}>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${phase === 'verifying' ? 100 : pct}%` }]} />
          </View>
          <Text style={styles.progressText}>
            {phase === 'verifying'
              ? 'نتحقق من سلامة الملف وتوقيعه…'
              : progress
                ? `${mb(progress.written)} من ${mb(progress.total)} (${pct}%)`
                : 'يبدأ التنزيل…'}
          </Text>
        </View>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}

      {phase === 'needPermission' && (
        <View style={styles.permission}>
          <Text style={styles.permissionText}>
            لتثبيت التحديث، فعّل «السماح من هذا المصدر» لتطبيق «كيف» مرة واحدة، ثم ارجع للتطبيق.
          </Text>
          <Button title="فتح الإعدادات" icon="settings" onPress={openPermissionSettings} />
        </View>
      )}

      {phase === 'available' && <Button title="تحديث الآن" icon="download" onPress={start} />}
      {(phase === 'downloading' || phase === 'paused') && (
        <Text style={styles.progressText}>يكمل التنزيل في الخلفية حتى لو سكّرت التطبيق.</Text>
      )}
      {phase === 'failed' && <Button title="إعادة المحاولة" icon="refresh" onPress={retry} />}
      {/* Never lock anyone in: the browser download always works as a fallback. */}
      {(phase === 'failed' || phase === 'paused' || phase === 'needPermission') && !testing && (
        <Button title="تحميل من الرابط" icon="open-outline" variant="secondary" onPress={openLink} />
      )}
      {phase === 'readyToInstall' && <Button title="تثبيت" icon="download" onPress={retry} />}

      {!mandatory && phase !== 'verifying' && <Button title="لاحقاً" variant="ghost" onPress={later} />}
      {mandatory && auth.status === 'signedOut' && (
        <Button title="المالك؟ سجّل دخولك" variant="ghost" onPress={() => setOwnerLogin(true)} />
      )}
    </View>
  );

  if (mandatory) {
    // Nothing else of the app is reachable until the update is installed.
    return (
      <SafeAreaView style={styles.fullscreen}>
        <ScrollView contentContainerStyle={styles.center}>{body}</ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <>
      {children}
      <Modal transparent animationType="fade" visible onRequestClose={later}>
        <View style={styles.backdrop}>{body}</View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fullscreen: { flex: 1, backgroundColor: colors.background },
  center: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: spacing.lg },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  iconWrap: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.text, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  meta: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
  warn: { color: colors.warning, fontSize: 14, textAlign: 'center' },
  notesBox: { maxHeight: 160, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.md },
  notes: { color: colors.text, fontSize: 15, lineHeight: 24 },
  progressWrap: { gap: spacing.xs },
  progressTrack: { height: 10, borderRadius: 5, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  progressText: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  permission: { gap: spacing.sm },
  permissionText: { color: colors.text, fontSize: 14, lineHeight: 22, textAlign: 'center' },
});
