import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { enablePush, pushState } from '@/push';
import { canFullScreen, openFullScreenSettings } from '@/calls/lockscreen';
import { alignRight, colors, radius, spacing } from '@/theme';

/**
 * «الإشعارات مطفية» on المحادثات when notifications are off.
 * Android: asks again, or opens the app's settings once Android stops asking.
 * Web: browsers need a tap before they may ask; an iPhone needs the app on the
 * home screen first.
 */
export function PushBanner() {
  const [state, setState] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const check = () => void pushState().then((s) => setState(s === 'on' && !canFullScreen() ? 'calls' : s));
    check();
    // Coming back from the phone's settings: check again.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, []);

  const android = Platform.OS === 'android';
  const show = android
    ? state === 'off' || state === 'denied' || state === 'calls'
    : state === 'off' || state === 'install';
  if (hidden || !show) return null;

  const install = state === 'install';
  const calls = state === 'calls'; // Android 14+: full-screen calls are switched off
  const settings = android && state === 'denied';
  const turnOn = () =>
    calls
      ? openFullScreenSettings()
      : settings
        ? void Linking.openSettings()
        : void enablePush(true).then((s) => setState(s));
  return (
    <View style={styles.card}>
      <Ionicons name={install ? 'share-outline' : 'notifications'} size={24} color={colors.primaryLight} />
      <View style={styles.body}>
        <Text style={styles.title}>
          {install ? 'الإشعارات على الآيفون' : calls ? 'المكالمات على شاشة القفل' : 'الإشعارات مطفية'}
        </Text>
        <Text style={styles.text}>
          {install
            ? 'من Safari اضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية»، وافتح «كيف» من هناك.'
            : calls
              ? 'اسمح لـ«كيف» بإشعارات ملء الشاشة، عشان تطلع لك المكالمة والجوال مقفول.'
              : settings
                ? 'فعّلها من الإعدادات ← الإشعارات، عشان توصلك الرسائل وطلبات الصداقة.'
                : 'عشان توصلك الرسائل وطلبات الصداقة (الاسم فقط، بدون محتوى الرسالة).'}
        </Text>
        {install ? null : (
          <Pressable style={styles.btn} onPress={turnOn} accessibilityRole="button">
            <Text style={styles.btnText}>{settings || calls ? 'فتح الإعدادات' : 'تفعيل'}</Text>
          </Pressable>
        )}
      </View>
      <Pressable onPress={() => setHidden(true)} hitSlop={10} accessibilityLabel="إخفاء">
        <Ionicons name="close" size={20} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  body: { flex: 1, gap: 4 },
  title: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: alignRight },
  text: { color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: alignRight },
  btn: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    marginTop: 6,
  },
  btnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
