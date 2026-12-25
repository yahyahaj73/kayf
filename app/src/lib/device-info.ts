import { Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { randomId } from '@/crypto/random';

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

/**
 * The same value for this phone whoever signs in, also after reinstalling (Android's
 * id for our app, hashed, so the phone's own number never leaves it). Only the
 * administration sees a reference number made from it.
 */
function makeDeviceId(): string {
  try {
    if (Platform.OS === 'android') {
      const id = Application.getAndroidId();
      return id ? bytesToHex(sha256(utf8ToBytes(`kayf:${id}`))).slice(0, 40) : '';
    }
    if (Platform.OS === 'web') {
      const saved = globalThis.localStorage?.getItem('kayf.device');
      if (saved) return saved;
      const id = randomId(20);
      globalThis.localStorage?.setItem('kayf.device', id);
      return id;
    }
  } catch {
    /* no storage, no number */
  }
  return '';
}
export const deviceId = makeDeviceId();

export const platformName = Platform.OS;

export const appVersionName =
  Platform.OS === 'web'
    ? 'web'
    : `${Application.nativeApplicationVersion ?? ''}-build${Application.nativeBuildVersion ?? ''}`;

/** Sent with every request so «الأجهزة والجلسات» stays accurate (URI-encoded: headers are ASCII only). */
export const deviceNameHeader = encodeURIComponent(deviceName().slice(0, 64));
