import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, I18nManager, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useChatEngine } from '@/chat/ChatProvider';
import { ChatMessage } from '@/chat/engine';
import { openFile } from '@/chat/media/open-file';
import { prepareForListening } from '@/chat/media/playback';
import { useMediaUri } from '@/chat/media/useMediaUri';
import { alignRight, colors, spacing } from '@/theme';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** A voice message or a song (`title`): play / pause, tap the bar to jump. */
export function VoicePlayer({ m, title, onFinished }: { m: ChatMessage; title?: string; onFinished?: () => void }) {
  const engine = useChatEngine();
  const uri = useMediaUri(m.local);
  const width = useRef(0);
  const player = useAudioPlayer(uri ? { uri } : null);
  const status = useAudioPlayerStatus(player);
  const total = status.duration || m.file?.duration || 0;
  const progress = total > 0 ? Math.min(1, status.currentTime / total) : 0;

  useEffect(() => {
    if (status.didJustFinish) {
      void player.seekTo(0);
      onFinished?.();
    }
  }, [status.didJustFinish, player, onFinished]);

  // If playback doesn't start within a few seconds, say so and offer another app.
  const [failed, setFailed] = useState(false);
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (status.playing && watchdog.current) {
      clearTimeout(watchdog.current);
      watchdog.current = null;
    }
  }, [status.playing]);
  useEffect(() => () => void (watchdog.current && clearTimeout(watchdog.current)), []);

  const busy = m.fileState === 'downloading';
  async function toggle() {
    if (!m.local) {
      await engine?.download(m.peer, m.id);
      return;
    }
    if (status.playing) {
      player.pause();
      return;
    }
    setFailed(false);
    await prepareForListening();
    player.play();
    if (watchdog.current) clearTimeout(watchdog.current);
    watchdog.current = setTimeout(() => setFailed(true), 4000);
  }

  return (
    <View style={styles.row}>
      <Pressable style={styles.play} onPress={toggle} accessibilityLabel={status.playing ? 'إيقاف' : 'تشغيل'}>
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Ionicons name={!m.local ? 'arrow-down' : status.playing ? 'pause' : 'play'} size={22} color="#fff" />
        )}
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        {title ? (
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        ) : null}
        <Pressable
          style={styles.touch}
          disabled={!m.local || !total}
          onLayout={(e) => (width.current = e.nativeEvent.layout.width)}
          onPress={(e) => {
            // The bar fills from the right in a right-to-left app.
            const x = e.nativeEvent.locationX / (width.current || 1);
            const at = I18nManager.isRTL || Platform.OS === 'web' ? 1 - x : x;
            void player.seekTo(Math.max(0, Math.min(1, at)) * total);
          }}
          accessibilityRole="adjustable"
          accessibilityLabel="موضع التشغيل"
        >
          <View style={styles.track} pointerEvents="none">
            <View style={[styles.fill, { width: `${progress * 100}%` }]} />
          </View>
        </Pressable>
        {failed && !status.playing ? (
          <Pressable
            onPress={() => uri && void openFile(uri, m.file?.mime ?? 'audio/mp4', m.file?.name ?? 'voice.m4a')}
          >
            <Text style={styles.failed}>تعذّر التشغيل · افتحه بتطبيق آخر</Text>
          </Pressable>
        ) : (
          <Text style={styles.time}>{fmt(status.playing || status.currentTime > 0 ? status.currentTime : total)}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, width: 220 },
  play: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: alignRight },
  touch: { paddingVertical: 6 },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: '#fff' },
  time: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  failed: { color: colors.warning, fontSize: 11, textDecorationLine: 'underline' },
});
