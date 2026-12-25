import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { confirm, notice } from '@/lib/confirm';
import { KayfPlace } from '@modules/kayf-place';

export interface Here {
  lat: number;
  lng: number;
  acc?: number;
}

const DENIED = 'اسمح لـ«كيف» بالموقع من إعدادات الجوال';

/** Asks for the permission only here: when the person taps «الموقع». */
async function allowed(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const { ACCESS_FINE_LOCATION: fine, ACCESS_COARSE_LOCATION: coarse } = PermissionsAndroid.PERMISSIONS;
  if (await PermissionsAndroid.check(coarse)) return true;
  const r = await PermissionsAndroid.requestMultiple([fine, coarse]);
  if (r[coarse] === 'granted' || r[fine] === 'granted') return true;
  if (r[coarse] === 'never_ask_again') {
    const go = await confirm('الموقع مقفل', DENIED, [{ label: 'فتح الإعدادات', value: 'open' }]);
    if (go) await Linking.openSettings();
  }
  return false;
}

/** Where I am now; null (after saying why) when it can't be known. */
export async function locate(): Promise<Here | null> {
  if (!(await allowed())) return null;
  try {
    if (Platform.OS === 'web') {
      const p = await new Promise<GeolocationPosition>((ok, no) =>
        navigator.geolocation.getCurrentPosition(ok, no, {
          enableHighAccuracy: true,
          timeout: 15_000,
          maximumAge: 30_000,
        }),
      );
      return { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy) };
    }
    if (!KayfPlace) throw new Error('NOT_HERE');
    if (!KayfPlace.enabled()) {
      const go = await confirm('موقع الجوال مطفي', 'شغّل الموقع من إعدادات الجوال وارجع.', [
        { label: 'فتح الإعدادات', value: 'open' },
      ]);
      if (go) KayfPlace.openLocationSettings();
      return null;
    }
    return await KayfPlace.current(20_000);
  } catch (e) {
    const denied = (e as { code?: number }).code === 1;
    notice(
      'ما قدرنا نحدد موقعك',
      denied ? 'اسمح للمتصفح بالموقع وحاول مرة ثانية' : 'جرّب قرب شباك أو برّا، وحاول مرة ثانية',
    );
    return null;
  }
}
