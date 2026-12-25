import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, spacing } from '@/theme';

/** Under a captured photo / video: send on the right, «ذكرياتي» on the left (RTL row). */
export function SendBar({
  busy,
  onSend,
  label,
  icon = 'send',
  onSave,
}: {
  busy: boolean;
  onSend: () => void;
  /** «إرسال إلى», «إرسال», «التالي». */
  label: string;
  icon?: 'send' | 'arrow-back';
  /** Camera tab: keep it in «ذكرياتي». */
  onSave?: () => void;
}) {
  return (
    <View style={styles.row}>
      <Pressable
        style={[styles.send, busy && { opacity: 0.6 }]}
        onPress={onSend}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Text style={styles.sendText}>{label}</Text>
        <Ionicons
          name={icon}
          size={18}
          color="#fff"
          style={icon === 'send' ? { transform: [{ scaleX: -1 }] } : undefined}
        />
      </Pressable>
      {onSave && (
        <Pressable style={styles.round} onPress={onSave} disabled={busy} accessibilityLabel="حفظ في ذكرياتي">
          <Ionicons name="download-outline" size={20} color="#fff" />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.md },
  round: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  send: {
    height: 46,
    borderRadius: 23,
    paddingHorizontal: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  sendText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
