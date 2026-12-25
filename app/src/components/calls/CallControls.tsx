import { StyleSheet, View } from 'react-native';
import { spacing } from '@/theme';
import { callSound } from '@/calls/sound';
import { CallButton } from './CallButton';
import { RouteButton } from './RouteButton';
import { SwipeButton } from './SwipeButton';

export const RED = '#EF4444';
const GREEN = '#22C55E';

/** A ringing call: «رد» on the right, «رفض» on the left. */
export function RingingControls({
  video,
  onAnswer,
  onDecline,
}: {
  video: boolean;
  onAnswer: (withCamera: boolean) => void;
  onDecline: () => void;
}) {
  return (
    <View style={[styles.row, styles.bottom]}>
      <SwipeButton icon={video ? 'videocam' : 'call'} label="رد" color={GREEN} onDone={() => onAnswer(true)} />
      {video ? <CallButton icon="call-outline" label="رد بالصوت" onPress={() => onAnswer(false)} /> : null}
      <SwipeButton icon="call" label="رفض" color={RED} down onDone={onDecline} />
    </View>
  );
}

export interface Controls {
  muted: boolean;
  /** null: no camera button (the friend's app is too old). */
  camera: boolean | null;
  screen: boolean;
  onEnd: () => void;
  endLabel: string;
  onMute: () => void;
  /** Something here was touched (keeps the buttons on the screen). */
  onTouch?: () => void;
  onCamera: () => void;
  onFlip: () => void;
  /** Missing while it isn't possible (not connected yet, a browser without it). */
  onScreen?: () => void;
  onAdd?: () => void;
}

/**
 * The buttons of every call (voice, video, group), right
 * to left: إضافة · الشاشة · قلب · الكاميرا, and under them السماعة · إنهاء · كتم.
 */
export function CallControls(c: Controls) {
  return (
    <>
      <View style={styles.row}>
        {c.onAdd ? <CallButton icon="person-add" label="إضافة" onPress={c.onAdd} /> : null}
        {c.onScreen ? (
          <CallButton icon="phone-portrait-outline" label="الشاشة" onPress={c.onScreen} on={c.screen} />
        ) : null}
        {c.camera ? <CallButton icon="camera-reverse" label="قلب" onPress={c.onFlip} /> : null}
        {c.camera !== null ? (
          <CallButton
            icon={c.camera ? 'videocam' : 'videocam-off'}
            label="الكاميرا"
            onPress={c.onCamera}
            on={c.camera}
          />
        ) : null}
      </View>
      <View style={[styles.row, styles.bottom]}>
        {callSound.canSwitchSpeaker ? <RouteButton onTouch={c.onTouch} /> : null}
        <CallButton icon="call" label={c.endLabel} onPress={c.onEnd} bg={RED} down />
        <CallButton
          icon={c.muted ? 'mic-off' : 'mic'}
          label={c.muted ? 'مكتوم' : 'كتم'}
          onPress={c.onMute}
          on={c.muted}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-end', paddingBottom: spacing.md },
  bottom: { paddingBottom: spacing.lg },
});
