import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Device from 'expo-device';

/** How this device appears in «الجلسات» (no identifiers, just a readable name). */
export function deviceName(): string {
  if (Platform.OS === 'web') {
    const ua = globalThis.navigator?.userAgent ?? '';
    const browser = /Edg\//.test(ua)
      ? 'Edge'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'متصفح';
    const os = /iPhone/.test(ua)
      ? 'iPhone'
      : /iPad/.test(ua)
        ? 'iPad'
        : /Android/.test(ua)
          ? 'Android'
          : /Mac OS X/.test(ua)
            ? 'Mac'
            : /Windows/.test(ua)
              ? 'Windows'
              : '';
    return os ? `${browser} – ${os}` : browser;
  }
  return [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || Platform.OS;
}

export const platformName = Platform.OS;

export const appVersionName =
  Platform.OS === 'web'
    ? 'web'
    : `${Application.nativeApplicationVersion ?? ''}-build${Application.nativeBuildVersion ?? ''}`;

/** Sent with every request so «الأجهزة والجلسات» stays accurate (URI-encoded: headers are ASCII only). */
export const deviceNameHeader = encodeURIComponent(deviceName().slice(0, 64));
