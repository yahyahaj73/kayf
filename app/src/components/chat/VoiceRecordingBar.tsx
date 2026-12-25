import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { clock, Cut, RecState, Take } from '@/chat/media/useVoiceRecorder';
import { colors, radius, spacing } from '@/theme';
import { VoiceTrim } from './VoiceTrim';

/** While holding the mic: red 🎤, timer and «اسحب للإلغاء ‹» (like WhatsApp). */
export function HoldBar({ durationMs, slide }: { durationMs: number; slide: number }) {
  return (
    <View style={styles.hold}>
      <Ionicons name="mic" size={22} color={colors.danger} />
      <Text style={styles.time}>{clock(durationMs)}</Text>
      <Text style={[styles.slide, { opacity: 1 - Math.min(0.8, Math.abs(slide) / 140) }]}>اسحب للإلغاء ‹</Text>
    </View>
  );
}

/** Above the mic while holding: 🔒 and ⌃ (slide up to record hands-free). */
export function LockPill({ lift }: { lift: number }) {
  const near = Math.min(1, Math.max(0, -lift / 90));
  return (
    <View style={[styles.pill, { transform: [{ translateY: -near * 24 }] }]} pointerEvents="none">
      <Ionicons name={near > 0.95 ? 'lock-closed' : 'lock-open-outline'} size={20} color={colors.text} />
      <Ionicons name="chevron-up" size={18} color={colors.textMuted} />
    </View>
  );
}

/**
 * Locked (hands-free) recording, like WhatsApp: timer + live waveform + the
 * view-once «1» toggle; then 🗑, «⏸ إيقاف واستماع» (play + trim, or go on
 * recording) and the round send button.
 */
export function LockedPanel({
  state,
  durationMs,
  levels,
  take,
  cut,
  onCut,
  once,
  onToggleOnce,
  onDelete,
  onPauseResume,
  onSend,
}: {
  state: RecState;
  durationMs: number;
  levels: number[];
  /** Stopped: listen to it and trim it before sending. */
  take: Take | null;
  cut: Cut | null;
  onCut: (c: Cut) => void;
  once: boolean;
  onToggleOnce: () => void;
  onDelete: () => void;
  onPauseResume: () => void;
  onSend: () => void;
}) {
  const paused = state === 'paused';
  return (
    <View style={styles.panel}>
      <View style={styles.top}>
        {paused && take ? (
          <VoiceTrim take={take} cut={cut ?? { start: 0, end: take.ms }} onCut={onCut} />
        ) : (
          <>
            <Text style={styles.time}>{clock(durationMs)}</Text>
            <View style={styles.wave}>
              {levels.map((v, i) => (
                <View key={i} style={[styles.bar, { height: 4 + v * 22 }]} />
              ))}
            </View>
          </>
        )}
        <Pressable
          onPress={onToggleOnce}
          hitSlop={8}
          style={[styles.once, once && styles.onceOn]}
          accessibilityRole="switch"
          accessibilityState={{ checked: once }}
          accessibilityLabel="مرة واحدة"
        >
          <Text style={[styles.onceText, once && { color: '#fff' }]}>1</Text>
        </Pressable>
      </View>
      <View style={styles.bottom}>
        <Pressable onPress={onDelete} hitSlop={10} accessibilityLabel="حذف التسجيل">
          <Ionicons name="trash" size={26} color={colors.danger} />
        </Pressable>
        <Pressable onPress={onPauseResume} style={styles.pause} accessibilityRole="button">
          <Ionicons name={paused ? 'mic' : 'pause'} size={18} color={paused ? colors.danger : colors.text} />
          <Text style={styles.pauseText}>{paused ? 'متابعة التسجيل' : 'إيقاف واستماع'}</Text>
        </Pressable>
        <Pressable onPress={onSend} style={styles.send} accessibilityLabel={once ? 'إرسال لمرة واحدة' : 'إرسال'}>
          <Ionicons name="send" size={22} color={colors.primary} style={{ transform: [{ scaleX: -1 }] }} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hold: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 46 },
  time: { color: colors.text, fontSize: 16, fontVariant: ['tabular-nums'], minWidth: 42 },
  slide: { flex: 1, color: colors.textMuted, fontSize: 14, textAlign: 'center' },
  pill: {
    position: 'absolute',
    bottom: 64,
    // Over the round button (the right side).
    ...(Platform.OS === 'web' ? { right: spacing.sm + 2 } : { start: spacing.sm + 2 }),
    width: 42,
    paddingVertical: spacing.sm,
    borderRadius: 21,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    gap: 2,
  },
  panel: { width: '100%', gap: spacing.md, paddingVertical: spacing.xs },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  wave: { flex: 1, height: 28, flexDirection: 'row', alignItems: 'center', gap: 2, overflow: 'hidden' },
  bar: { width: 3, borderRadius: 2, backgroundColor: colors.primaryLight },
  once: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onceOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  onceText: { color: colors.textMuted, fontSize: 13, fontWeight: '800' },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  pause: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
  },
  pauseText: { color: colors.text, fontSize: 15 },
  send: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
