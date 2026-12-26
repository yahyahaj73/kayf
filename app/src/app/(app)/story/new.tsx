import { SharpImage } from '@/components/SharpImage';
import { MAX_FILE_TEXT } from '@/chat/media/types';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ApiError } from '@/api/client';
import { pickPhotoOrVideo, TooLargeError } from '@/chat/media/pick';
import { useChatEngine } from '@/chat/ChatProvider';
import { PublishOptions } from '@/components/stories/PublishOptions';
import { Screen } from '@/components/Screen';
import { errorMessage } from '@/i18n/errors';
import { takePendingStory } from '@/stories/pending';
import { colors, radius, spacing } from '@/theme';

const BGS: [string, string][] = [
  ['#7B3FE4', '#4A1FA8'],
  ['#FF9A3C', '#FF3C6E'],
  ['#00B4D8', '#3A0CA3'],
  ['#43E97B', '#0F9D8A'],
  ['#F15BB5', '#7F00FF'],
  ['#111827', '#000000'],
  ['#E9C46A', '#B8860B'],
  ['#EF4444', '#5B0F0F'],
];

/** «قصة جديدة»: a text story, or the photo / video handed over by the camera. */
export default function NewStory() {
  const engine = useChatEngine();
  const [media, setMedia] = useState(() => takePendingStory());
  const [text, setText] = useState('');
  const [bg, setBg] = useState(BGS[0]!);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const player = useVideoPlayer(media?.kind === 'video' ? (media.preview ?? null) : null, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });

  async function fromGallery() {
    setError(null);
    try {
      const picked = await pickPhotoOrVideo();
      if (!picked) return;
      setMedia({
        kind: picked.info.kind === 'video' ? 'video' : 'image',
        preview: picked.uri,
        load: async () => picked,
      });
    } catch (e) {
      setError(e instanceof TooLargeError ? `الملف أكبر من ${MAX_FILE_TEXT}` : 'تعذّر فتح الوسائط');
    }
  }

  async function publish(ids: string[], hours: 12 | 24 | 48) {
    if (!engine?.stories) return;
    if (!media && !text.trim()) return setError('اكتب شي');
    setBusy(true);
    setError(null);
    try {
      await engine.stories.post(media ? { picked: await media.load() } : { text: text.trim(), bg }, ids, hours);
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      setError(errorMessage(e instanceof ApiError ? e.code : undefined));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: 'قصة جديدة' }} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {media ? (
          <View style={styles.preview}>
            {media.kind === 'video' ? (
              <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
            ) : media.preview ? (
              <SharpImage uri={media.preview} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : null}
          </View>
        ) : (
          <>
            <LinearGradient colors={bg} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.preview}>
              <TextInput
                style={styles.textInput}
                value={text}
                onChangeText={setText}
                placeholder="اكتب قصتك…"
                placeholderTextColor="rgba(255,255,255,0.6)"
                multiline
                maxLength={700}
                autoFocus
              />
            </LinearGradient>
            <Pressable
              style={styles.gallery}
              onPress={() => void fromGallery()}
              accessibilityLabel="صورة أو فيديو من الوسائط"
            >
              <Ionicons name="images" size={20} color={colors.text} />
              <Text style={styles.galleryText}>صورة أو فيديو من الوسائط</Text>
            </Pressable>
            <View style={styles.bgs}>
              {BGS.map((b) => (
                <Pressable
                  key={b.join()}
                  onPress={() => setBg(b)}
                  style={[styles.bgRing, b === bg && styles.bgOn]}
                  accessibilityLabel={`خلفية ${b[0]}`}
                >
                  <LinearGradient colors={b} style={styles.bgDot} />
                </Pressable>
              ))}
            </View>
          </>
        )}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <PublishOptions busy={busy} onPublish={(ids, h) => void publish(ids, h)} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
  preview: {
    height: 420,
    borderRadius: radius.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  textInput: {
    color: '#fff',
    fontSize: 26,
    fontWeight: '700',
    textAlign: 'center',
    padding: spacing.lg,
    width: '100%',
  },
  gallery: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  galleryText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  bgs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
  bgRing: { padding: 3, borderRadius: 22, borderWidth: 2, borderColor: 'transparent' },
  bgOn: { borderColor: colors.text },
  bgDot: { width: 34, height: 34, borderRadius: 17 },
  error: { color: colors.danger, textAlign: 'center' },
});
