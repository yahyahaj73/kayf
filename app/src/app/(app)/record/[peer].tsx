import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useChatEngine } from '@/chat/ChatProvider';
import { MAX_FILE_BYTES, Picked } from '@/chat/media/types';
import { Sheet } from '@/components/Sheet';
import { colors, spacing } from '@/theme';

const MAX_SECONDS = 60;

/** A round video message (up to 60 s), sent permanent or view once. */
export default function RecordVideoNote() {
  const { peer } = useLocalSearchParams<{ peer: string }>();
  const engine = useChatEngine();
  const camera = useRef<CameraView>(null);
  const [cam, askCam] = useCameraPermissions();
  const [mic, askMic] = useMicrophonePermissions();
  const [recording, setRecording] = useState(false);
  const [facing, setFacing] = useState<'front' | 'back'>('front');
  const [seconds, setSeconds] = useState(0);
  const [ready, setReady] = useState<Picked | null>(null);

  useEffect(() => {
    // Asked only now, the first time someone records a video message.
    if (cam && !cam.granted && cam.canAskAgain) void askCam();
    if (mic && !mic.granted && mic.canAskAgain) void askMic();
  }, [cam, mic, askCam, askMic]);

  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(t);
  }, [recording]);

  async function start() {
    if (!camera.current || recording) return;
    setSeconds(0);
    setRecording(true);
    const started = Date.now();
    try {
      const r = await camera.current.recordAsync({ maxDuration: MAX_SECONDS });
      if (!r?.uri) return;
      const bytes = await new File(r.uri).bytes();
      if (bytes.length > MAX_FILE_BYTES) return;
      setReady({
        bytes,
        info: {
          kind: 'videonote',
          name: 'video-note.mp4',
          mime: 'video/mp4',
          size: bytes.length,
          duration: Math.max(1, Math.round((Date.now() - started) / 1000)),
          width: 480,
          height: 480,
        },
      });
    } finally {
      setRecording(false);
    }
  }

  const granted = cam?.granted && mic?.granted;

  if (Platform.OS === 'web') {
    return (
      <SafeAreaView style={styles.safe}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text style={styles.msg}>تصوير رسالة الفيديو متاح في تطبيق أندرويد حالياً.</Text>
        <Pressable onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>رجوع</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      <Pressable style={styles.close} onPress={() => router.back()} hitSlop={12} accessibilityLabel="إلغاء">
        <Ionicons name="close" size={30} color="#fff" />
      </Pressable>
      <View style={styles.center}>
        {granted ? (
          <View style={styles.circle}>
            <CameraView
              ref={camera}
              style={StyleSheet.absoluteFill}
              facing={facing}
              mode="video"
              mute={false}
              mirror={facing === 'front'}
            />
          </View>
        ) : (
          <Text style={styles.msg}>اسمح لـ«كيف» باستخدام الكاميرا والمايكروفون لتصوير رسالة فيديو.</Text>
        )}
        <Text style={styles.timer}>
          {recording ? `${seconds} / ${MAX_SECONDS} ث` : 'اضغط الزر للتصوير، واضغطه مرة ثانية للإيقاف'}
        </Text>
      </View>
      <View style={styles.controls}>
        <Pressable
          onPress={() => setFacing(facing === 'front' ? 'back' : 'front')}
          disabled={recording}
          accessibilityLabel="تبديل الكاميرا"
        >
          <Ionicons name="camera-reverse" size={32} color="#fff" />
        </Pressable>
        <Pressable
          onPress={() => (recording ? camera.current?.stopRecording() : start())}
          disabled={!granted}
          style={[styles.shutter, recording && styles.shutterOn]}
          accessibilityLabel={recording ? 'إيقاف' : 'تصوير'}
        />
        <View style={{ width: 32 }} />
      </View>
      <Sheet
        visible={!!ready}
        title="إرسال رسالة الفيديو"
        options={[
          { key: 'keep', label: 'إرسال', icon: 'send' },
          { key: 'once', label: 'إرسال لمرة واحدة', icon: 'flame', hint: 'تختفي من الجوالين بعد ما يشوفها صديقك' },
          { key: 'drop', label: 'حذف', icon: 'trash', danger: true },
        ]}
        onPick={async (k) => {
          if (ready && k !== 'drop') await engine?.sendFile(String(peer), ready, k === 'once');
          setReady(null);
          if (k !== 'drop') router.back();
        }}
        onClose={() => setReady(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  close: { position: 'absolute', top: spacing.xl, start: spacing.md, zIndex: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  circle: {
    width: 300,
    height: 300,
    borderRadius: 150,
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: colors.primary,
  },
  timer: { color: '#fff', fontSize: 14 },
  msg: { color: '#fff', fontSize: 15, textAlign: 'center', paddingHorizontal: spacing.xl },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingBottom: spacing.xl },
  shutter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 5,
    borderColor: '#fff',
    backgroundColor: colors.primary,
  },
  shutterOn: { backgroundColor: colors.danger, borderRadius: 18 },
  back: { alignSelf: 'center', marginTop: spacing.lg },
  backText: { color: colors.primaryLight, fontSize: 16 },
});
