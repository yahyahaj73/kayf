import { useCallback, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useChatEngine } from '@/chat/ChatProvider';
import type { Captured } from '@/camera/captured';
import { CameraCapture } from '@/components/camera/CameraCapture';
import { CapturedPreview } from '@/components/camera/CapturedPreview';
import { ManyPreview } from '@/components/camera/ManyPreview';
import { SendBar } from '@/components/camera/SendBar';
import { colors, spacing } from '@/theme';
import { notice } from '@/lib/confirm';

/**
 * The 📷 button in a chat, like WhatsApp: tap = photo, hold = video, colour
 * filters on photos, then send normally or once. Filmed in the app → no
 * gallery label.
 */
export default function ChatCamera() {
  const { peer } = useLocalSearchParams<{ peer: string }>();
  const engine = useChatEngine();
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [busy, setBusy] = useState(false);
  const retake = useCallback(() => setCaptured(null), []);
  const [many, setMany] = useState<Captured[] | null>(null);
  const again = useCallback(() => setMany(null), []);

  if (Platform.OS === 'web' && process.env.EXPO_PUBLIC_EDIT_TEST !== '1') {
    return (
      <SafeAreaView style={styles.safe}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text style={styles.msg}>الكاميرا متاحة في تطبيق أندرويد حالياً.</Text>
        <Pressable onPress={() => router.back()} style={styles.back}>
          <Text style={styles.backText}>رجوع</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.safe}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* Stays mounted under the preview: it is still saving the full-size photo. */}
      <CameraCapture
        active={!captured && !many}
        onCaptured={setCaptured}
        onMany={setMany}
        topStart={
          <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="إغلاق">
            <Ionicons name="close" size={30} color="#fff" />
          </Pressable>
        }
      />
      {captured && (
        <CapturedPreview
          captured={captured}
          onRetake={retake}
          footer={(finish, filtering, once) => (
            <SendBar
              busy={busy || filtering}
              label="إرسال"
              onSend={async () => {
                setBusy(true);
                try {
                  await engine?.sendFile(String(peer), await finish(), once);
                  router.back();
                } catch {
                  notice('تعذّر الإرسال، حاول مرة ثانية');
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
        />
      )}
      {many ? (
        <ManyPreview
          shots={many}
          onChange={setMany}
          onRetake={again}
          footer={
            <SendBar
              busy={busy}
              label={`إرسال (${many.length})`}
              onSend={async () => {
                setBusy(true);
                try {
                  for (const m of many) await engine?.sendFile(String(peer), await m.load(), false);
                  router.back();
                } catch {
                  notice('تعذّر الإرسال، حاول مرة ثانية');
                } finally {
                  setBusy(false);
                }
              }}
            />
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  msg: { color: '#fff', fontSize: 15, textAlign: 'center', paddingHorizontal: spacing.xl, marginTop: 120 },
  back: { alignSelf: 'center', marginTop: spacing.lg },
  backText: { color: colors.primaryLight, fontSize: 16 },
});
