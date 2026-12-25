import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ChatMessage } from '@/chat/engine';
import { callLabel } from '@/chat/engine/store';
import { useStartCall } from '@/calls/start';
import { clock } from '@/lib/time';
import { alignRight, colors, radius, spacing } from '@/theme';

/** «📞 مكالمة صوتية · 3:12» / «مكالمة فائتة» inside the chat; tap to call back. */
export function CallLine({ m, onLongPress }: { m: ChatMessage; onLongPress: (m: ChatMessage) => void }) {
  const c = m.call!;
  const startCall = useStartCall();
  const bad = c.outcome !== 'done';
  const label = callLabel(m).replace(/^\S+ /, ''); // the icon is drawn separately
  return (
    <Pressable
      onPress={() => startCall(m.peer, c.video)}
      onLongPress={() => onLongPress(m)}
      style={[styles.box, m.mine ? styles.mine : styles.theirs]}
      accessibilityRole="button"
      accessibilityLabel={`${label} · اضغط للاتصال`}
    >
      <View style={[styles.icon, { backgroundColor: bad ? 'rgba(239,68,68,0.18)' : 'rgba(34,197,94,0.18)' }]}>
        <Ionicons
          name={c.video ? 'videocam' : m.mine ? 'call-outline' : 'call'}
          size={18}
          color={bad ? colors.danger : colors.success}
        />
      </View>
      <View>
        <Text style={styles.text}>{label}</Text>
        <Text style={styles.time}>
          {m.mine ? 'صادرة' : 'واردة'} · {clock(m.at)}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    maxWidth: '82%',
  },
  mine: { alignSelf: 'flex-start', backgroundColor: colors.primaryDark },
  theirs: { alignSelf: 'flex-end', backgroundColor: colors.surfaceRaised },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  text: { color: colors.text, fontSize: 15, fontWeight: '600', textAlign: alignRight },
  time: { color: colors.textMuted, fontSize: 11, textAlign: alignRight, marginTop: 2 },
});
