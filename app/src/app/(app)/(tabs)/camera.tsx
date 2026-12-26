import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setOutgoing } from '@/camera/outgoing';
import { TAB_BAR_HEIGHT } from '@/components/KayfTabBar';
import { useChatEngine } from '@/chat/ChatProvider';
import { SAVED_TEXT, savePlace, saveShot } from '@/camera/save-place';
import type { Captured } from '@/camera/captured';
import { CameraCapture } from '@/components/camera/CameraCapture';
import { CapturedPreview } from '@/components/camera/CapturedPreview';
import { ManyPreview } from '@/components/camera/ManyPreview';
import { SendBar } from '@/components/camera/SendBar';
import { colors, radius, spacing } from '@/theme';

/**
 * The camera tab, like Snapchat: the app opens here (Android). Take a photo or
 * a video, then «إرسال إلى…»: «قصتي», private stories and friends (each copy
 * end-to-end encrypted, normal or once). The camera is released when another
 * tab is open or the app is in the background. CAMERA is asked by its button.
 */
export default function CameraTab() {
  const engine = useChatEngine();
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [captured, setCaptured] = useState<Captured | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const retake = useCallback(() => setCaptured(null), []);
  /** «لقطات متعددة». */
  const [many, setMany] = useState<Captured[] | null>(null);
  const again = useCallback(() => setMany(null), []);
  const showing = !!captured || !!many;
  const { bottom } = useSafeAreaInsets();
  // The camera fills the whole screen under the floating tab bar, so the photo
  // stays exactly where it was after the shot (the bar only goes away).
  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({ tabBarStyle: showing ? { display: 'none' } : { position: 'absolute' } });
  }, [navigation, showing]);
  /** Back from «إرسال إلى…» after sending: shoot again. */
  const sent = useCallback(() => {
    setCaptured(null);
    setMany(null);
    setToast('تم الإرسال');
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  if (Platform.OS === 'web' && process.env.EXPO_PUBLIC_EDIT_TEST !== '1') {
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.msg}>الكاميرا متاحة في تطبيق أندرويد حالياً.</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* Stays mounted under the preview: it is still saving the full-size photo. */}
      <CameraCapture
        active={focused && foreground && !showing}
        autoAsk={false}
        onCaptured={setCaptured}
        onMany={setMany}
        bottomInset={Math.max(bottom, spacing.sm) + TAB_BAR_HEIGHT}
        bottomEnd={
          <Pressable style={styles.memBtn} onPress={() => router.push('/memories')} accessibilityLabel="ذكرياتي">
            <Ionicons name="images" size={24} color="#fff" />
          </Pressable>
        }
      />
      {captured && (
        <CapturedPreview
          captured={captured}
          onRetake={retake}
          footer={(finish, filtering, once) => (
            <SendBar
              busy={filtering || saving}
              label="إرسال إلى"
              onSend={() => {
                // Started now: what is on the screen is noted before «إرسال إلى» covers it.
                const file = finish();
                file.catch(() => undefined);
                setOutgoing({ kind: captured.kind, preview: captured.preview, files: [finish], once, done: sent });
                router.push('/send-to');
              }}
              onSave={async () => {
                setSaving(true);
                try {
                  if (!engine) return;
                  const place = await saveShot(engine, await finish());
                  setCaptured(null);
                  setToast(SAVED_TEXT[place]);
                } catch {
                  setToast('تعذّر الحفظ، حاول مرة ثانية');
                } finally {
                  setSaving(false);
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
              busy={saving}
              label="إرسال إلى"
              onSend={() => {
                setOutgoing({
                  kind: 'image',
                  preview: many[0]?.preview,
                  files: many.map((m) => m.load),
                  once: false,
                  done: sent,
                });
                router.push('/send-to');
              }}
              onSave={async () => {
                setSaving(true);
                try {
                  if (!engine) return;
                  let place = savePlace(engine);
                  for (const m of many) place = await saveShot(engine, await m.load());
                  setMany(null);
                  setToast(SAVED_TEXT[place]);
                } catch {
                  setToast('تعذّر الحفظ، حاول مرة ثانية');
                } finally {
                  setSaving(false);
                }
              }}
            />
          }
        />
      ) : null}
      {!!toast && (
        <View style={styles.toast} pointerEvents="none">
          <Text style={styles.toastText}>{toast}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  msg: { color: colors.textMuted, fontSize: 15, textAlign: 'center', paddingHorizontal: spacing.xl },
  toast: {
    position: 'absolute',
    top: 80,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  toastText: { color: '#fff', fontSize: 15 },
  memBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
});
