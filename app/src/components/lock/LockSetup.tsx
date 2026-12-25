import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import * as biometric from '@/security/biometric';
import { setLock } from '@/security/chat-lock';
import { alignRight, colors, radius, spacing } from '@/theme';

type How = 'bio' | 'code' | 'both';
const HOWS: { key: How; label: string; hint: string }[] = [
  { key: 'bio', label: 'البصمة أو الوجه', hint: 'نفس قفل جوالك' },
  { key: 'code', label: 'رمز سري', hint: 'رمز خاص بالمحادثات المقفلة، غير رمز الجوال' },
  { key: 'both', label: 'الاثنين', hint: 'تفتح بالبصمة أو بالرمز' },
];
const MIN_CODE = 4;

/** «قفل المحادثة»: how locked chats open on this phone. */
export function LockSetup({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: () => void }) {
  const { state } = useAuth();
  const me = state.status === 'signedIn' ? state.user.id : '';
  const keyboard = useKeyboardInset();
  const [canBio, setCanBio] = useState(false);
  const [how, setHow] = useState<How>('code');
  const [code, setCode] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setCode('');
    setAgain('');
    setError('');
    void biometric.isAvailable().then((ok) => {
      setCanBio(ok);
      setHow(ok ? 'both' : 'code');
    });
  }, [visible]);

  async function save() {
    const needsCode = how !== 'bio';
    if (needsCode && code.length < MIN_CODE) return setError(`الرمز ${MIN_CODE} خانات أو أكثر`);
    if (needsCode && code !== again) return setError('الرمزين مو متطابقين');
    setBusy(true);
    setError('');
    try {
      if (how !== 'code' && !((await biometric.prepare()) && (await biometric.authenticate('فعّل قفل المحادثات'))))
        return setError('ما ضبطت البصمة، حاول مرة ثانية أو اختر الرمز');
      await setLock(me, { bio: how !== 'code', code: needsCode ? code : undefined });
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { marginBottom: keyboard }]}>
        <Text style={styles.title}>قفل المحادثات</Text>
        {HOWS.filter((h) => canBio || h.key === 'code').map((h) => (
          <Pressable
            key={h.key}
            onPress={() => setHow(h.key)}
            style={styles.row}
            accessibilityRole="radio"
            accessibilityState={{ checked: how === h.key }}
          >
            <Ionicons
              name={how === h.key ? 'radio-button-on' : 'radio-button-off'}
              size={24}
              color={how === h.key ? colors.primaryLight : colors.textMuted}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{h.label}</Text>
              <Text style={styles.hint}>{h.hint}</Text>
            </View>
          </Pressable>
        ))}
        {how !== 'bio' ? (
          <>
            <TextField
              icon="keypad"
              secure
              value={code}
              onChangeText={setCode}
              placeholder="الرمز السري (أرقام أو حروف)"
              maxLength={64}
              autoComplete="off"
              accessibilityLabel="الرمز السري الجديد"
            />
            <TextField
              icon="keypad"
              secure
              value={again}
              onChangeText={setAgain}
              placeholder="اكتبه مرة ثانية"
              maxLength={64}
              autoComplete="off"
              accessibilityLabel="تأكيد الرمز"
            />
          </>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button title="تم" onPress={save} loading={busy} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  label: { color: colors.text, fontSize: 16, textAlign: alignRight },
  hint: { color: colors.textMuted, fontSize: 13, textAlign: alignRight },
  error: { color: colors.warning, fontSize: 14, textAlign: 'center' },
});
