import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AdminUser, adminApi, storageApi } from '@/api/endpoints';
import { randomId } from '@/crypto/random';
import { Button } from '@/components/Button';
import { alignRight, colors, radius, spacing } from '@/theme';

/**
 * Owner: a temporary password for a member (24 h, one use, forced change).
 * Type one yourself or take a random one; either way it is shown so it can be
 * selected and copied.
 */
export function TempPasswordSheet({
  user,
  onClose,
  twoStep = false,
}: {
  user: AdminUser | null;
  onClose: () => void;
  /** «كلمة مرور إضافية بديلة»: replaces a forgotten two-step password. */
  twoStep?: boolean;
}) {
  const min = twoStep ? 6 : 8;
  const [typed, setTyped] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTyped('');
    setResult(null);
    setError('');
    setCopied(false);
  }, [user]);

  async function issue(password?: string) {
    if (!user) return;
    if (password !== undefined && password.length < min) return setError(`${min} أحرف على الأقل`);
    setBusy(true);
    setError('');
    try {
      if (twoStep) {
        const pw = password ?? randomId(10);
        await storageApi.setTwoStep(user.id, pw);
        setResult(pw);
      } else setResult((await adminApi.tempPassword(user.id, password)).tempPassword);
    } catch {
      setError(twoStep ? 'تعذّر الحفظ' : 'تعذّر إنشاء كلمة مؤقتة');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!result) return;
    await Clipboard.setStringAsync(result);
    setCopied(true);
  }

  return (
    <Modal visible={!!user} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        <Text style={styles.title}>{twoStep ? 'كلمة مرور إضافية بديلة' : 'كلمة مرور مؤقتة'}</Text>
        <Text style={styles.user}>
          {user?.displayName} · <Text style={styles.ltr}>@{user?.username}</Text>
        </Text>
        {result ? (
          <>
            <View style={styles.box}>
              <Text selectable style={styles.password}>
                {result}
              </Text>
              <Pressable onPress={copy} hitSlop={10} accessibilityLabel="نسخ" style={styles.copy}>
                <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={22} color={colors.primaryLight} />
                <Text style={styles.copyText}>{copied ? 'تم النسخ' : 'نسخ'}</Text>
              </Pressable>
            </View>
            <Text style={styles.note}>
              {twoStep
                ? 'هذه كلمة «التحقق بخطوتين» الجديدة للعضو. يقدر يغيّرها من «الخصوصية والأمان». لن تظهر مرة ثانية.'
                : 'صالحة ٢٤ ساعة ولمرة واحدة، وبعد الدخول يغيّرها العضو. لن تظهر مرة ثانية.'}
            </Text>
            <Button title="تم" onPress={onClose} />
          </>
        ) : (
          <>
            <TextInput
              style={styles.input}
              value={typed}
              onChangeText={setTyped}
              placeholder={twoStep ? 'اكتب الكلمة الإضافية الجديدة' : 'اكتب كلمة مؤقتة'}
              placeholderTextColor={colors.textFaint}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={128}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Button title="حفظ هذه الكلمة" onPress={() => issue(typed)} loading={busy} disabled={!typed} />
            <Button title="كلمة عشوائية" variant="secondary" icon="shuffle" onPress={() => issue()} disabled={busy} />
            {!twoStep && <Text style={styles.note}>سيُسجَّل خروج العضو من كل الأجهزة.</Text>}
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  input: {
    color: colors.text,
    fontSize: 17,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    textAlign: 'right',
  },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  password: {
    flex: 1,
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
    writingDirection: 'ltr',
    textAlign: 'left',
  },
  copy: { alignItems: 'center' },
  copyText: { color: colors.primaryLight, fontSize: 12 },
  user: { color: colors.textMuted, fontSize: 14, textAlign: 'center', marginTop: -spacing.sm },
  ltr: { writingDirection: 'ltr' },
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  error: { color: colors.danger, fontSize: 13, textAlign: alignRight },
});
