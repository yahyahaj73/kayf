import { I18nManager } from 'react-native';
import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from '@/auth/AuthProvider';
import { DialogHost } from '@/components/DialogHost';
import { UpdateGate } from '@/updates/UpdateGate';

// The whole app is Arabic, right-to-left.
I18nManager.allowRTL(true);
I18nManager.forceRTL(true);

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        <UpdateGate>
          <Slot />
        </UpdateGate>
        <DialogHost />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
