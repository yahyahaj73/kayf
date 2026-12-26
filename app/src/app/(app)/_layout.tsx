import { TapWatcher } from '@/push/TapWatcher';
import { StyleSheet, Text, View } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import { AccountWatcher } from '@/accounts/AccountWatcher';
import { useAuth } from '@/auth/AuthProvider';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { Screen } from '@/components/Screen';
import { AppLock } from '@/security/AppLock';
import { ChatProvider } from '@/chat/ChatProvider';
import { CallWatcher } from '@/components/calls/CallWatcher';
import { colors, font, spacing } from '@/theme';

/** Everything behind login. Wrapped in the Face ID / passcode lock. */
export default function AppLayout() {
  const { state } = useAuth();

  if (state.status === 'loading') return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  if (state.status === 'signedOut') return <Redirect href="/login" />;

  // Signed in with a temporary password: nothing else is reachable until it's replaced.
  if (state.user.mustChangePassword) {
    return (
      <Screen scroll>
        <View style={styles.forced}>
          <Text style={styles.title}>عيّن كلمة مرور جديدة</Text>
          <Text style={styles.text}>دخلت بكلمة مرور مؤقتة من المالك. اختر كلمة مرور جديدة خاصة بك للمتابعة.</Text>
          <ChangePasswordForm currentLabel="كلمة المرور المؤقتة" />
        </View>
      </Screen>
    );
  }

  return (
    <AppLock>
      <ChatProvider>
        <TapWatcher />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.text,
            headerTitleStyle: { fontWeight: '700' },
            headerTitleAlign: 'center',
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.background },
            headerBackTitle: '',
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="chat/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="archive" options={{ title: 'الأرشيف' }} />
          <Stack.Screen name="locked" options={{ title: 'المحادثات المقفلة' }} />
          <Stack.Screen name="unlock" options={{ headerShown: false }} />
          <Stack.Screen name="lock-settings" options={{ title: 'قفل المحادثات' }} />
          <Stack.Screen name="place" options={{ title: 'إرسال الموقع' }} />
          <Stack.Screen name="map/[peer]/[id]" options={{ title: 'الموقع' }} />
          <Stack.Screen name="search" options={{ title: 'إضافة صديق' }} />
          <Stack.Screen name="sessions" options={{ title: 'الأجهزة' }} />
          <Stack.Screen name="privacy" options={{ title: 'آخر ظهور ومتصل الآن' }} />
          <Stack.Screen name="privacy-choice" options={{ title: '' }} />
          <Stack.Screen name="two-step" options={{ title: 'التحقق بخطوتين' }} />
          <Stack.Screen name="blocked" options={{ title: 'المحظورون' }} />
          <Stack.Screen name="security" options={{ title: 'الخصوصية والأمان' }} />
          <Stack.Screen name="change-password" options={{ title: 'تغيير كلمة المرور' }} />
          <Stack.Screen name="delete-account" options={{ title: 'حذف حسابي' }} />
          <Stack.Screen name="chat-settings" options={{ title: 'إعدادات المحادثة' }} />
          <Stack.Screen name="wallpaper" options={{ title: 'خلفية المحادثات' }} />
          <Stack.Screen name="admin" options={{ title: 'لوحة التحكم' }} />
          <Stack.Screen name="app-updates" options={{ title: 'تحديثات التطبيق' }} />
          <Stack.Screen name="owner/[tool]" options={{ title: '' }} />
          <Stack.Screen name="download-link" options={{ title: 'رابط تحميل التطبيق' }} />
          <Stack.Screen name="account" options={{ title: 'الحساب' }} />
          <Stack.Screen name="friend/[id]" options={{ title: '' }} />
          <Stack.Screen name="call" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="group-call" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="send-to" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
          <Stack.Screen name="private-story" options={{ title: 'قصة خاصة' }} />
          <Stack.Screen name="story/camera" options={{ headerShown: false }} />
        </Stack>
        <CallWatcher />
        <AccountWatcher />
      </ChatProvider>
    </AppLock>
  );
}

const styles = StyleSheet.create({
  forced: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.md,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  title: { ...font.title, color: colors.text, textAlign: 'center' },
  text: {
    ...font.body,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: spacing.md,
  },
});
