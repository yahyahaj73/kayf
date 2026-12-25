import { MAX_FILE_TEXT } from '@/chat/media/types';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { TooLargeError, pickPhotoOrVideo } from '@/chat/media/pick';
import type { Captured } from '@/camera/captured';
import { CameraCapture } from '@/components/camera/CameraCapture';
import { CapturedPreview } from '@/components/camera/CapturedPreview';
import { SendBar } from '@/components/camera/SendBar';
import { setPendingStory } from '@/stories/pending';
import { spacing } from '@/theme';

/**
 * «إضافة قصة» like Telegram's story camera: ← back, flash, «مقطع مرئي · صورة»,
 * shutter, flip, gallery (Photo Picker → «تم رفع … من الوسائط»), and «Aa» for a
 * text story. No live stream, no collage.
 */
export default function StoryCamera() {
  const [error, setError] = useState('');
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [leaving, setLeaving] = useState(false);
  const retake = useCallback(() => setCaptured(null), []);

  async function fromGallery() {
    setError('');
    try {
      const picked = await pickPhotoOrVideo();
      if (!picked) return;
      setPendingStory({
        kind: picked.info.kind === 'video' ? 'video' : 'image',
        preview: picked.uri,
        load: async () => picked,
      });
      router.replace('/story/new');
    } catch (e) {
      setError(e instanceof TooLargeError ? `الملف أكبر من ${MAX_FILE_TEXT}` : 'تعذّر فتح الوسائط');
    }
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <CameraCapture
        modes
        autoAsk
        active={!captured}
        onCaptured={setCaptured}
        topStart={
          <Pressable style={styles.round} onPress={() => router.back()} hitSlop={10} accessibilityLabel="رجوع">
            <Ionicons name="arrow-forward" size={24} color="#fff" />
          </Pressable>
        }
        topEnd={
          <Pressable
            style={styles.round}
            onPress={() => router.replace('/story/new')}
            hitSlop={10}
            accessibilityLabel="قصة نصية"
          >
            <Text style={styles.aa}>Aa</Text>
          </Pressable>
        }
        bottomEnd={
          <Pressable style={styles.round} onPress={() => void fromGallery()} hitSlop={10} accessibilityLabel="المعرض">
            <Ionicons name="images" size={24} color="#fff" />
          </Pressable>
        }
      />
      {captured && (
        <CapturedPreview
          captured={captured}
          canOnce={false}
          onRetake={retake}
          footer={(finish, busy) => (
            <SendBar
              busy={busy || leaving}
              label="التالي"
              icon="arrow-back"
              onSend={async () => {
                // The full-size photo must be saved before this camera closes.
                setLeaving(true);
                setError('');
                try {
                  const full = captured.full?.catch(() => null);
                  const picked = await finish();
                  setPendingStory({
                    kind: picked.info.kind === 'video' ? 'video' : 'image',
                    preview: picked.uri ?? (await full) ?? captured.preview,
                    load: async () => picked,
                  });
                  router.replace('/story/new');
                } catch {
                  setError('تعذّر تجهيز القصة، حاول مرة ثانية');
                } finally {
                  setLeaving(false);
                }
              }}
            />
          )}
        />
      )}
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aa: { color: '#fff', fontSize: 18, fontWeight: '800' },
  error: {
    position: 'absolute',
    top: 110,
    alignSelf: 'center',
    color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 12,
  },
});
