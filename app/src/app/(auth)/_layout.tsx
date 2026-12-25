import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/auth/AuthProvider';
import { colors } from '@/theme';

/** Screens for signed-out users. Signed-in users are sent to the app. */
export default function AuthLayout() {
  const { state } = useAuth();
  if (state.status === 'signedIn') return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
