import { ReactNode, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SPEEDS } from '@/editor/types';
import { cleanLink } from '@/editor/link';
import { colors, radius, spacing } from '@/theme';

function Card({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'web' ? undefined : 'padding'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="إغلاق" />
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Done({ label = 'تم', onPress }: { label?: string; onPress: () => void }) {
  return (
    <Pressable style={styles.done} onPress={onPress} accessibilityRole="button">
      <Text style={styles.doneText}>{label}</Text>
    </Pressable>
  );
}

/** «الروابط». */
export function LinkSheet({
  visible,
  value,
  onClose,
  onDone,
}: {
  visible: boolean;
  value: string | null;
  onClose: () => void;
  onDone: (link: string | null) => void;
}) {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (visible) {
      setText(value ?? '');
      setBad(false);
    }
  }, [visible, value]);
  return (
    <Card visible={visible} title="إضافة رابط" onClose={onClose}>
      <TextInput
        autoFocus
        value={text}
        onChangeText={(t) => {
          setText(t);
          setBad(false);
        }}
        placeholder="example.com"
        placeholderTextColor={colors.textFaint}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={styles.input}
        accessibilityLabel="الرابط"
      />
      {bad ? <Text style={styles.bad}>الرابط غير صحيح</Text> : null}
      <Done
        onPress={() => {
          if (!text.trim()) return onDone(null);
          const link = cleanLink(text);
          if (link) onDone(link);
          else setBad(true);
        }}
      />
    </Card>
  );
}

/** «العداد الزمني» (photos): 3 to 60 seconds, or no limit. */
export function TimerSheet({
  visible,
  value,
  onClose,
  onDone,
}: {
  visible: boolean;
  value: number | null;
  onClose: () => void;
  onDone: (seconds: number | null) => void;
}) {
  const [s, setS] = useState(value ?? 10);
  useEffect(() => {
    if (visible) setS(value ?? 10);
  }, [visible, value]);
  const step = (d: number) => setS((v) => Math.max(3, Math.min(60, v + d)));
  return (
    <Card visible={visible} title="مدة عرض الصورة" onClose={onClose}>
      <View style={styles.timer}>
        <Pressable onPress={() => step(1)} style={styles.round} accessibilityLabel="زيادة">
          <Ionicons name="add" size={26} color="#fff" />
        </Pressable>
        <Text style={styles.seconds}>{s} ث</Text>
        <Pressable onPress={() => step(-1)} style={styles.round} accessibilityLabel="نقص">
          <Ionicons name="remove" size={26} color="#fff" />
        </Pressable>
      </View>
      <View style={styles.chips}>
        {[3, 5, 10, 15, 30, 60].map((v) => (
          <Pressable key={v} onPress={() => setS(v)} style={[styles.chip, v === s && styles.chipOn]}>
            <Text style={styles.chipText}>{v}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.note}>مع «مرة واحدة»: تختفي الصورة من عند صديقك بعد هذي المدة.</Text>
      <Done onPress={() => onDone(s)} />
      <Pressable onPress={() => onDone(null)} style={styles.plain}>
        <Text style={styles.plainText}>بدون حد</Text>
      </Pressable>
    </Card>
  );
}

/** «أوضاع اللقطات» (videos): speed, and the video's own sound. */
export function ModeSheet({
  visible,
  speed,
  muted,
  onClose,
  onSpeed,
  onMuted,
}: {
  visible: boolean;
  speed: number;
  muted: boolean;
  onClose: () => void;
  onSpeed: (v: number) => void;
  onMuted: (m: boolean) => void;
}) {
  return (
    <Card visible={visible} title="أوضاع اللقطات" onClose={onClose}>
      <View style={styles.chips}>
        {SPEEDS.map((m) => (
          <Pressable
            key={m.value}
            onPress={() => onSpeed(m.value)}
            style={[styles.chip, m.value === speed && styles.chipOn]}
            accessibilityState={{ selected: m.value === speed }}
          >
            <Text style={styles.chipText}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        style={styles.switch}
        onPress={() => onMuted(!muted)}
        accessibilityRole="switch"
        accessibilityState={{ checked: muted }}
      >
        <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={22} color={colors.primaryLight} />
        <Text style={styles.switchText}>{muted ? 'صوت الفيديو مكتوم' : 'صوت الفيديو شغّال'}</Text>
      </Pressable>
      <Done onPress={onClose} />
    </Card>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'center', padding: spacing.lg, backgroundColor: 'rgba(0,0,0,0.6)' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  input: {
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    textAlign: 'left',
    writingDirection: 'ltr',
  },
  bad: { color: colors.danger, fontSize: 13, textAlign: 'center' },
  done: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingVertical: 12, alignItems: 'center' },
  doneText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  plain: { alignItems: 'center', paddingVertical: 4 },
  plainText: { color: colors.textMuted, fontSize: 15 },
  timer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  round: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seconds: { color: colors.text, fontSize: 30, fontWeight: '800', minWidth: 90, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
  chip: { backgroundColor: colors.surfaceRaised, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 8 },
  chipOn: { backgroundColor: colors.primary },
  chipText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  switch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    justifyContent: 'center',
    padding: spacing.sm,
  },
  switchText: { color: colors.text, fontSize: 15 },
});
