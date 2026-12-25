import { ComponentProps, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { useChatEngine, useChatLocked, useChatSettings } from '@/chat/ChatProvider';
import { timerLabel } from '@/chat/engine';
import { LockSetup } from '@/components/lock/LockSetup';
import { confirm, notice } from '@/lib/confirm';
import { chatLock, readLock } from '@/security/chat-lock';
import { colors, radius, spacing } from '@/theme';
import { leaveFriend } from '@/lib/leave-friend';
import { TimerWheel } from './TimerWheel';

type Icon = ComponentProps<typeof Ionicons>['name'];

/**
 * The ⋮ button (chat header and the friend's profile):
 * مؤقت المحادثة · قفل المحادثة · إضافة جهة اتصال · تعطيل المشاركة · الخلفية · حظر · إلغاء الصداقة.
 */
export function ChatMenuButton({ peer, color = colors.text }: { peer: string; color?: string }) {
  const engine = useChatEngine();
  const settings = useChatSettings(peer);
  const { top } = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [wheel, setWheel] = useState(false);
  const [setup, setSetup] = useState(false);
  const { state } = useAuth();
  const saved = !!engine?.isSaved(peer);
  const locked = useChatLocked(peer);

  /** «حظر المستخدم» / «إلغاء الصداقة»: asked first, then back to the chats. */
  async function leave(what: 'block' | 'unfriend') {
    if (!(await leaveFriend(what, peer, engine?.friend(peer)?.name))) return;
    await engine?.refreshFriends();
    router.dismissTo('/');
  }

  // Only the one who turned it on can turn it off; the friend can add his own.
  const mine = !!settings.noShareMine;
  const theirs = !!settings.noShareTheirs;

  async function toggleShare() {
    if (!mine) {
      const ok = await confirm(
        'تعطيل المشاركة',
        'للطرفين: ما ينفع نسخ الرسائل، وتصوير الشاشة أو تسجيلها يطلع أسود (أندرويد).\nما يلغيها إلا أنت، وما يشمل حساب الإدارة.',
        [{ label: 'تعطيل', value: 'yes' }],
      );
      if (ok !== 'yes') return;
    }
    await engine?.changeChatSettings(peer, { noShare: !mine });
  }

  const saveLock = (on: boolean) =>
    engine?.setChatState(peer, { locked: on }).catch(() => notice('ما اكتمل', 'تأكد من الإنترنت وحاول مرة ثانية')) ??
    Promise.resolve();

  /** «قفل المحادثة»: how it opens is asked the first time only. */
  async function lock() {
    const me = state.status === 'signedIn' ? state.user.id : '';
    if (!(await readLock(me))) return setSetup(true);
    chatLock.unlock(); // I am in it already
    await saveLock(true);
    if (!saved) notice('🔒 انقفلت المحادثة', 'تلقاها فوق في «المحادثات المقفلة».');
  }

  /** Taking the lock off asks for the fingerprint / code again. */
  function unlock() {
    setOpen(false);
    router.push(`/unlock?peer=${peer}`);
  }

  const isFriend = !!engine?.friend(peer) && !engine.friend(peer)?.deleted;
  const all: { key: string; label: string; hint?: string; icon: Icon; danger?: boolean; run: () => void }[] = [
    {
      key: 'timer',
      label: 'مؤقت المحادثة',
      hint: settings.timer ? timerLabel(settings.timer) : undefined,
      icon: 'timer-outline',
      run: () => setWheel(true),
    },
    {
      key: 'lock',
      label: locked ? 'إلغاء قفل المحادثة' : 'قفل المحادثة',
      icon: locked ? 'lock-open-outline' : 'lock-closed-outline',
      run: () => (locked ? unlock() : void lock()),
    },
    {
      key: 'contact',
      label: 'إضافة جهة اتصال',
      icon: 'person-add-outline',
      run: () => router.push(`/friend/${peer}?edit=1`),
    },
    {
      key: 'share',
      label: mine ? 'السماح بالمشاركة' : 'تعطيل المشاركة',
      hint: theirs ? `عطّلها ${engine?.friend(peer)?.name ?? 'صديقك'}` : undefined,
      icon: mine ? 'share-outline' : 'eye-off-outline',
      run: () => void toggleShare(),
    },
    {
      key: 'wallpaper',
      label: 'خلفية المحادثة',
      icon: 'image-outline',
      run: () => router.push(`/wallpaper?peer=${peer}`),
    },
    { key: 'block', label: 'حظر المستخدم', icon: 'ban-outline', danger: true, run: () => void leave('block') },
    ...(isFriend
      ? [
          {
            key: 'unfriend',
            label: 'إلغاء الصداقة',
            icon: 'person-remove-outline' as const,
            danger: true,
            run: () => void leave('unfriend'),
          },
        ]
      : []),
  ];

  // My own chat: only what makes sense there.
  const items = saved ? all.filter((i) => i.key === 'lock' || i.key === 'wallpaper') : all;

  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={10} accessibilityLabel="المزيد">
        <Ionicons name="ellipsis-vertical" size={22} color={color} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="إغلاق" />
        <View style={[styles.menu, { top: top + 48 }]}>
          {items.map((it) => (
            <Pressable
              key={it.key}
              style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.border }]}
              onPress={() => {
                setOpen(false);
                it.run();
              }}
            >
              <Ionicons name={it.icon} size={20} color={it.danger ? colors.danger : colors.text} />
              <Text style={[styles.label, it.danger && { color: colors.danger }]} numberOfLines={1}>
                {it.label}
              </Text>
              {it.hint ? (
                <Text style={styles.hint} numberOfLines={1}>
                  {it.hint}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </View>
      </Modal>
      <LockSetup
        visible={setup}
        onClose={() => setSetup(false)}
        onDone={() => {
          setSetup(false);
          void lock();
        }}
      />
      <TimerWheel
        visible={wheel}
        value={settings.timer}
        onClose={() => setWheel(false)}
        onDone={(ms) => {
          setWheel(false);
          void engine?.changeChatSettings(peer, { timer: ms });
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  // The left side, under the ⋮ (phones swap left / right in a right-to-left app).
  menu: {
    position: 'absolute',
    ...(Platform.OS === 'web' ? { left: spacing.sm } : { end: spacing.sm }),
    minWidth: 210,
    maxWidth: '86%',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    paddingVertical: 6,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 12,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 44,
    paddingHorizontal: spacing.md,
  },
  label: { color: colors.text, fontSize: 16, flexShrink: 0 },
  hint: { color: colors.primaryLight, fontSize: 13, flexShrink: 1 },
});
