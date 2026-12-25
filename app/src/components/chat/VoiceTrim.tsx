import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { prepareForListening } from '@/chat/media/playback';
import { clock, Cut, MIN_VOICE_MS, Take } from '@/chat/media/useVoiceRecorder';
import { colors, spacing } from '@/theme';

const BARS = 40;

/** The whole recording squeezed into a fixed number of bars. */
function squeeze(levels: number[]) {
  if (!levels.length) return Array.from({ length: BARS }, () => 0.1);
  return Array.from({ length: BARS }, (_, i) => {
    const a = Math.floor((i * levels.length) / BARS);
    const b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / BARS));
    return Math.max(...levels.slice(a, b));
  });
}

/**
 * Listen before sending, like Telegram: play / pause, and two handles on the
 * waveform to cut the beginning or the end. Time runs left to right, as in the
 * chat's player.
 */
export function VoiceTrim({ take, cut, onCut }: { take: Take; cut: Cut; onCut: (c: Cut) => void }) {
  const player = useAudioPlayer({ uri: take.uri }, { updateInterval: 60 });
  const status = useAudioPlayerStatus(player);
  const [width, setWidth] = useState(0);
  const bars = useMemo(() => squeeze(take.levels), [take]);
  const at = status.currentTime * 1000;

  // Stop at the end handle.
  useEffect(() => {
    if (status.playing && at >= cut.end - 30) {
      player.pause();
      void player.seekTo(cut.start / 1000);
    }
  }, [at, status.playing, cut.start, cut.end, player]);

  async function toggle() {
    if (status.playing) return player.pause();
    await prepareForListening();
    if (at < cut.start - 50 || at >= cut.end - 100 || status.didJustFinish) await player.seekTo(cut.start / 1000);
    player.play();
  }

  const latest = useRef({ cut, width, onCut, ms: take.ms, player });
  latest.current = { cut, width, onCut, ms: take.ms, player };
  const handle = (side: 'start' | 'end') => {
    let from = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from = latest.current.cut[side];
        latest.current.player.pause();
      },
      onPanResponderMove: (_, g) => {
        const l = latest.current;
        if (!l.width) return;
        const v = from + (g.dx / l.width) * l.ms;
        // Never shorter than what can be sent.
        const gap = Math.min(MIN_VOICE_MS, l.ms);
        l.onCut(
          side === 'start'
            ? { ...l.cut, start: Math.max(0, Math.min(v, l.cut.end - gap)) }
            : { ...l.cut, end: Math.min(l.ms, Math.max(v, l.cut.start + gap)) },
        );
      },
      onPanResponderRelease: () => void latest.current.player.seekTo(latest.current.cut.start / 1000),
    });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [left, right] = useMemo(() => [handle('start'), handle('end')], []);

  const x = (ms: number) => (take.ms > 0 ? (ms / take.ms) * width : 0);
  const shown = status.playing ? at - cut.start : cut.end - cut.start;
  return (
    <>
      <Pressable onPress={toggle} style={styles.play} accessibilityLabel={status.playing ? 'إيقاف' : 'استماع'}>
        <Ionicons name={status.playing ? 'pause' : 'play'} size={18} color="#fff" />
      </Pressable>
      <View style={styles.box} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {bars.map((v, i) => {
          const t = ((i + 0.5) / BARS) * take.ms;
          const inside = t >= cut.start && t <= cut.end;
          const played = inside && at > cut.start + 50 && t <= at;
          return (
            <View
              key={i}
              style={[
                styles.bar,
                { height: 4 + v * 24, opacity: inside ? 1 : 0.25 },
                played && { backgroundColor: '#fff' },
              ]}
            />
          );
        })}
        {width > 0 ? (
          <>
            <View
              {...left.panHandlers}
              style={[styles.grab, { left: x(cut.start) - 14 }]}
              accessibilityLabel="بداية المقطع"
            >
              <View style={styles.handle} />
            </View>
            <View
              {...right.panHandlers}
              style={[styles.grab, { left: x(cut.end) - 14 }]}
              accessibilityLabel="نهاية المقطع"
            >
              <View style={styles.handle} />
            </View>
          </>
        ) : null}
      </View>
      <Text style={styles.time}>{clock(Math.max(0, shown))}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  play: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  box: {
    flex: 1,
    height: 36,
    marginHorizontal: spacing.sm,
    direction: 'ltr',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bar: { width: 3, borderRadius: 2, backgroundColor: colors.primaryLight },
  grab: { position: 'absolute', top: -4, bottom: -4, width: 28, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 5, height: 36, borderRadius: 3, backgroundColor: '#fff' },
  time: { color: colors.text, fontSize: 15, fontVariant: ['tabular-nums'], minWidth: 38, textAlign: 'center' },
});
