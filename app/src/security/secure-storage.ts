import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * On iPhone/Android, values go into the Keychain / Keystore (hardware-backed,
 * readable only by this app, and excluded from backups).
 * On the web/PWA there is no keychain, so we fall back to localStorage.
 */
const isWeb = Platform.OS === 'web';

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function setItem(key: string, value: string): Promise<void> {
  if (isWeb) {
    globalThis.localStorage?.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value, options);
}

export async function getItem(key: string): Promise<string | null> {
  if (isWeb) return globalThis.localStorage?.getItem(key) ?? null;
  return SecureStore.getItemAsync(key, options);
}

export async function removeItem(key: string): Promise<void> {
  if (isWeb) {
    globalThis.localStorage?.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key, options);
}
