import { useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { dialogs } from '@/lib/confirm';
import { colors, radius, spacing } from '@/theme';

/** Draws the questions and notices of lib/confirm in the app's own style. */
export function DialogHost() {
  const d = useSyncExternalStore(dialogs.subscribe, dialogs.current, () => null);
  if (!d) return null;
  const close = () => dialogs.answer(d.id, null);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={styles.fill}>
        <Pressable style={[StyleSheet.absoluteFill, styles.backdrop]} onPress={close} accessibilityLabel="إغلاق" />
        <View style={styles.card} accessibilityRole="alert">
          <Text style={styles.title}>{d.title}</Text>
          {d.message ? <Text style={styles.text}>{d.message}</Text> : null}
          <View style={styles.buttons}>
            {d.choices.map((c, i) => (
              <Pressable
                key={c.value}
                testID={i === 0 ? 'dialog-ok' : undefined}
                onPress={() => dialogs.answer(d.id, c.value)}
                style={({ pressed }) => [
                  styles.btn,
                  { backgroundColor: c.destructive ? colors.danger : colors.primary },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
              >
                <Text style={styles.btnText}>{c.label}</Text>
              </Pressable>
            ))}
            <Pressable
              testID={d.choices.length ? undefined : 'dialog-ok'}
              onPress={close}
              style={({ pressed }) => [styles.btn, styles.quiet, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={[styles.btnText, { color: colors.text }]}>{d.choices.length ? 'رجوع' : 'حسناً'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.6)' },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { color: colors.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  text: { color: colors.textMuted, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  buttons: { gap: spacing.sm, marginTop: spacing.md },
  btn: { minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  quiet: { backgroundColor: colors.surfaceRaised },
  pressed: { opacity: 0.75 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
