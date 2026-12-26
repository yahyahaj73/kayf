import { ComponentProps, ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { alignRight, colors, radius, spacing } from '@/theme';

export interface SheetOption {
  key: string;
  label: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  hint?: string;
  danger?: boolean;
}

/** A bottom sheet of choices (attachment menu, message actions…). */
export function Sheet({
  visible,
  title,
  header,
  options,
  onPick,
  onClose,
}: {
  visible: boolean;
  title?: string;
  /** Over the choices. */
  header?: ReactNode;
  options: SheetOption[];
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={[styles.sheet, { paddingBottom: spacing.xl + bottom }]}>
        {title ? <Text style={styles.title}>{title}</Text> : null}
        {header}
        {options.map((o) => (
          <Pressable
            key={o.key}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}
            onPress={() => {
              onClose();
              onPick(o.key);
            }}
          >
            {o.icon ? (
              <View style={styles.icon}>
                <Ionicons name={o.icon} size={22} color={o.danger ? colors.danger : colors.primaryLight} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, o.danger && { color: colors.danger }]}>{o.label}</Text>
              {o.hint ? <Text style={styles.hint}>{o.hint}</Text> : null}
            </View>
          </Pressable>
        ))}
        <Pressable style={styles.cancel} onPress={onClose}>
          <Text style={styles.cancelText}>إلغاء</Text>
        </Pressable>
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
    padding: spacing.md,
    paddingBottom: spacing.xl,
    gap: 2,
  },
  title: { color: colors.textMuted, fontSize: 13, textAlign: 'center', marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.md },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.text, fontSize: 16 },
  hint: { color: colors.textFaint, fontSize: 12, marginTop: 2, textAlign: alignRight },
  cancel: { alignItems: 'center', padding: spacing.md, marginTop: spacing.sm },
  cancelText: { color: colors.textMuted, fontSize: 16 },
});
