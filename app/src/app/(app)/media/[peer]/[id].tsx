import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LockGate } from '@/components/lock/LockGate';
import { useVideoPlayer, VideoView } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useChatEngine } from '@/chat/ChatProvider';
import { ChatMessage } from '@/chat/engine';
import { useMediaUri } from '@/chat/media/useMediaUri';
import { ExtrasChips } from '@/components/chat/MediaExtras';
import { VoicePlayer } from '@/components/chat/VoicePlayer';
import { useIsOwner, useNoShare } from '@/security/useNoShare';
import { useScreenCaptureBlocked } from '@/security/screen-protection';
import { colors, spacing } from '@/theme';

/**
 * Full-screen photo / video / voice. A view-once message from a friend is
 * removed from both phones when this screen closes. View-once: no screenshots.
 */
export default function MediaScreen() {
  const { peer } = useLocalSearchParams<{ peer: string }>();
  return (
    <LockGate peer={String(peer)}>
      <Viewer />
    </LockGate>
  );
}

function Viewer() {
  const { peer, id } = useLocalSearchParams<{ peer: string; id: string }>();
  const engine = useChatEngine();
  const [m, setM] = useState<ChatMessage | null>(null);
  const opened = useRef(false);
  // View-once: screenshots and recordings come out black (Android), except for the owner.
  // In a chat with «تعطيل المشاركة»: black too, and the friend is told of the attempt.
  const once = !!m?.file?.once;
  const owner = useIsOwner();
  const noShare = useNoShare('media-noshare', [String(peer)]);
  useScreenCaptureBlocked('media-viewer', !owner && (m === null || once)); // blocked until we know

  useEffect(() => {
    if (!engine) return;
    let live = true;
    (async () => {
      let msg = (await engine.messages(String(peer))).find((x) => x.id === String(id)) ?? null;
      if (msg && !msg.local && msg.fileState !== 'viewed') {
        await engine.download(String(peer), String(id));
        msg = (await engine.messages(String(peer))).find((x) => x.id === String(id)) ?? null;
      }
      if (live) setM(msg);
      if (msg?.local) opened.current = true;
    })();
    return () => {
      live = false;
    };
  }, [engine, peer, id]);

  // Closing a view-once message from a friend = it has been seen.
  useEffect(
    () => () => {
      if (opened.current && m && !m.mine && m.file?.once) void engine?.finishViewOnce(m.peer, m.id);
    },
    [engine, m],
  );

  const uri = useMediaUri(m?.local);
  // «العداد الزمني» on a view-once photo: it closes by itself.
  const limit = once && m && !m.mine && m.file?.kind === 'image' ? (m.file.seconds ?? null) : null;
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!limit || !uri) return;
    const end = Date.now() + limit * 1000;
    setLeft(limit);
    const t = setInterval(() => {
      const s = Math.ceil((end - Date.now()) / 1000);
      setLeft(Math.max(0, s));
      if (s <= 0) {
        clearInterval(t);
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }
    }, 200);
    return () => clearInterval(t);
  }, [limit, uri]);
  const kind = m?.file?.kind;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false, animation: 'fade' }} />
      <Pressable style={styles.close} onPress={() => router.back()} hitSlop={12} accessibilityLabel="إغلاق">
        <Ionicons name="close" size={30} color="#fff" />
      </Pressable>
      {left !== null ? (
        <Text style={styles.left} accessibilityLabel={`باقي ${left} ثانية`}>
          {left}
        </Text>
      ) : null}
      {m?.file?.once && !m.mine ? <Text style={styles.once}>🔂 تُعرض مرة واحدة، وتختفي عند الإغلاق</Text> : null}
      <View style={styles.body}>
        {!m || (!uri && m.fileState !== 'viewed') ? (
          <ActivityIndicator color="#fff" size="large" />
        ) : m.fileState === 'viewed' ? (
          <Text style={styles.gone}>تم عرض هذه الرسالة</Text>
        ) : kind === 'image' ? (
          <Image
            source={{ uri: uri! }}
            style={styles.full}
            resizeMode="contain"
            resizeMethod="resize"
            // Never decoded smaller than it is drawn.
            resizeMultiplier={1.5}
          />
        ) : kind === 'voice' || kind === 'audio' ? (
          <VoicePlayer m={m} />
        ) : (
          <Video uri={uri!} round={kind === 'videonote'} />
        )}
      </View>
      {m?.file && m.fileState !== 'viewed' ? <ExtrasChips extras={m.file} uri={once || noShare ? null : uri} /> : null}
    </SafeAreaView>
  );
}

function Video({ uri, round }: { uri: string; round: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.play();
  });
  return (
    <VideoView
      player={player}
      style={round ? styles.round : styles.full}
      contentFit={round ? 'cover' : 'contain'}
      nativeControls={!round}
      allowsPictureInPicture={false}
    />
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  left: {
    position: 'absolute',
    top: spacing.xl,
    end: spacing.md,
    zIndex: 2,
    minWidth: 38,
    height: 38,
    lineHeight: 34,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: '#fff',
    color: '#fff',
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  close: { position: 'absolute', top: spacing.xl, start: spacing.md, zIndex: 2 },
  once: { color: colors.warning, textAlign: 'center', marginTop: spacing.xl + spacing.md },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  full: { width: '100%', height: '100%' },
  round: { width: 300, height: 300, borderRadius: 150, overflow: 'hidden' },
  gone: { color: colors.textMuted, fontSize: 16 },
});
