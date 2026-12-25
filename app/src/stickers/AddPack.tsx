import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { ApiError } from '@/api/client';
import { Button } from '@/components/Button';
import { useStickers } from '@/chat/ChatProvider';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { colors, radius, spacing } from '@/theme';

const PROBLEM: Record<string, string> = {
  NOT_A_PACK_LINK: 'هذا مو رابط حزمة. لازم يكون مثل: t.me/addstickers/…',
  PACK_NOT_FOUND: 'ما لقينا الحزمة، تأكد من الرابط',
  STICKERS_OFF: 'جلب الحزم من تلجرام مو مفعّل للحين',
  TELEGRAM_UNAVAILABLE: 'تلجرام ما يرد الحين، حاول بعد شوي',
  PACK_TOO_LARGE: 'الحزمة كبيرة جداً (الحد 40 ميجا)',
  STORAGE_FULL: 'السيرفر ما فيه مساحة لحزمة جديدة',
  TOO_MANY_PACKS: 'وصلت الحد (100 حزمة)، احذف حزمة ما تستخدمها',
  RATE_LIMITED: 'أضفت حزم كثيرة، انتظر ساعة وحاول',
};

/** «إضافة حزمة»: paste a Telegram link. */
export function AddPack({
  visible,
  onClose,
  onAdded,
}: {
  visible: boolean;
  onClose: () => void;
  onAdded: (name: string) => void;
}) {
  const store = useStickers();
  const keyboard = useKeyboardInset();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function add() {
    if (!store || !link.trim()) return;
    setBusy(true);
    setError('');
    try {
      const pack = await store.import(link.trim());
      setLink('');
      onAdded(pack.name);
      onClose();
    } catch (e) {
      setError(PROBLEM[e instanceof ApiError ? e.code : ''] ?? 'ما ضبطت، تأكد من الإنترنت وحاول مرة ثانية');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { marginBottom: keyboard }]}>
        <Text style={styles.title}>إضافة حزمة ملصقات</Text>
        <Text style={styles.text}>من تلجرام: افتح الحزمة ← مشاركة ← نسخ الرابط، والصقه هنا.</Text>
        <TextInput
          value={link}
          onChangeText={setLink}
          placeholder="t.me/addstickers/…"
          placeholderTextColor={colors.textFaint}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
          accessibilityLabel="رابط الحزمة"
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={styles.row}>
          <Button title={busy ? 'لحظة…' : 'إضافة'} onPress={add} disabled={busy || !link.trim()} style={{ flex: 1 }} />
          <Button
            title="لصق"
            variant="secondary"
            onPress={() => void Clipboard.getStringAsync().then(setLink)}
            style={{ flex: 1 }}
          />
        </View>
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
  text: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 22 },
  input: {
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    padding: spacing.md,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  error: { color: colors.warning, fontSize: 14, textAlign: 'center' },
  row: { flexDirection: 'row', gap: spacing.sm },
});
