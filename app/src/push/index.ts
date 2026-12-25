import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getStoredUser } from '@/api/client';
import { pushApi } from '@/api/endpoints';
import { hasNativeCalls } from '@/calls/lockscreen';
import { DEMO } from '@/config';

/**
 * Android notifications through Firebase. The server only ever sends a name
 * («رسالة جديدة من …», «طلب صداقة جديد من …», «… قبل طلب صداقتك»); message
 * content never goes through Google. Rings / vibrates per the phone's mode.
 */
export type PushState = 'unsupported' | 'off' | 'on' | 'denied';

// While the app is open the live channel shows messages; no banner needed.
Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // …except for my other account on this phone.
    const to = (n.request.content.data as Record<string, unknown> | undefined)?.kayf_to;
    const show = typeof to === 'string' && to === (await getStoredUser(true))?.id;
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
  },
});

let channelReady = false;
async function channel() {
  if (channelReady || Platform.OS !== 'android') return;
  // Android never lets an app change a channel once created, and the first
  // one («messages») had no sound / vibration → a new channel, the old one goes.
  await Notifications.setNotificationChannelAsync('alerts', {
    name: 'الرسائل وطلبات الصداقة',
    importance: Notifications.AndroidImportance.HIGH,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    showBadge: true,
    sound: 'default',
    enableVibrate: true,
    vibrationPattern: [0, 250, 200, 250],
  });
  await Notifications.deleteNotificationChannelAsync('messages').catch(() => undefined);
  channelReady = true;
}

export async function pushState(): Promise<PushState> {
  if (DEMO || Platform.OS !== 'android') return 'unsupported';
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return 'on';
  return p.canAskAgain ? 'off' : 'denied';
}

/** Registers this phone for notifications. `ask` shows the system prompt if needed. */
export async function enablePush(ask: boolean): Promise<PushState> {
  const state = await pushState().catch(() => 'unsupported' as const);
  if (state === 'unsupported' || state === 'denied') return state;
  if (state === 'off') {
    if (!ask) return 'off';
    const r = await Notifications.requestPermissionsAsync();
    if (!r.granted) return r.canAskAgain ? 'off' : 'denied';
  }
  try {
    await channel();
    const { data } = await Notifications.getDevicePushTokenAsync();
    await pushApi.register({
      kind: 'fcm',
      token: String(data),
      nativeCalls: hasNativeCalls,
      other: (await getStoredUser(true))?.id,
    });
  } catch {
    // Offline or Google Play services missing: tried again next time the app opens.
  }
  return 'on';
}
