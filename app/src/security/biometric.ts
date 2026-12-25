import * as LocalAuthentication from 'expo-local-authentication';
import * as storage from './secure-storage';

/**
 * Native (iPhone / Android) app lock.
 * Uses Face ID / Touch ID / fingerprint, and if that fails or isn't set up,
 * the system falls back to the phone's own passcode / PIN / pattern.
 */
const ENABLED_KEY = 'devchat.appLockEnabled';

export async function isAvailable(): Promise<boolean> {
  // SECURITY_LEVEL >= SECRET means the phone has at least a passcode set,
  // so the lock always has something to fall back to.
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  return level !== LocalAuthentication.SecurityLevel.NONE;
}

export async function describeMethod(): Promise<string> {
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
  const enrolled = await LocalAuthentication.isEnrolledAsync();
  if (enrolled && types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
    return 'Face ID أو رمز الجوال';
  }
  if (enrolled && types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
    return 'البصمة أو رمز الجوال';
  }
  return 'رمز الجوال';
}

/** Ready to be asked (nothing to prepare on phones). */
export const prepare = isAvailable;

export async function authenticate(message = 'افتح كيف'): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: message,
    cancelLabel: 'إلغاء',
    fallbackLabel: 'استخدم رمز الجوال',
    // false = allow the device passcode when biometrics fail.
    disableDeviceFallback: false,
    requireConfirmation: false,
  });
  return result.success;
}

export async function isEnabled(): Promise<boolean> {
  return (await storage.getItem(ENABLED_KEY)) === '1';
}

/** Turning the lock on requires a successful check first. */
export async function enable(): Promise<boolean> {
  if (!(await isAvailable())) return false;
  if (!(await authenticate())) return false;
  await storage.setItem(ENABLED_KEY, '1');
  return true;
}

export async function disable(): Promise<boolean> {
  // Turning it off also needs proof it's really the owner of the phone.
  if (!(await authenticate())) return false;
  await storage.removeItem(ENABLED_KEY);
  return true;
}
