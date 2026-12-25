import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCall, useGroupCall } from '@/chat/ChatProvider';
import { answerUsed, closeGate, useAnswered, useCallGate } from '@/calls/lockscreen';
import { spacing } from '@/theme';

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Opens the call screen for an incoming call wherever the user is, and shows
 * a green «العودة للمكالمة» bar on top of the other screens during a call.
 */
export function CallWatcher() {
  const { engine, call } = useCall();
  const { call: group } = useGroupCall();
  const answered = useAnswered();
  const gate = useCallGate();
  const shown = useRef(false);
  const path = usePathname();
  const opened = useRef<string | null>(null);
  const insets = useSafeAreaInsets();
  const [, tick] = useState(0);

  useEffect(() => {
    if (call?.phase === 'incoming' && opened.current !== call.id && path !== '/call') {
      opened.current = call.id;
      router.push('/call');
    }
  }, [call?.phase, call?.id, path]);

  useEffect(() => {
    if (group?.phase === 'incoming' && opened.current !== group.id && path !== '/group-call') {
      opened.current = group.id;
      router.push('/group-call');
    }
  }, [group?.phase, group?.id, path]);

  // «رد» was pressed on the notification / lock screen: pick that call up.
  useEffect(() => {
    if (!answered || !engine) return;
    if (call?.phase === 'incoming' && call.id === answered.id) {
      answerUsed();
      void engine.calls.accept(answered.video);
    } else if (group?.phase === 'incoming' && group.id === answered.id) {
      answerUsed();
      void engine.group.accept(answered.video);
    }
  }, [answered, engine, call?.phase, call?.id, group?.phase, group?.id]);

  // That call left the screen, or never came: back behind the lock.
  const onCall = path === '/call' || path === '/group-call';
  useEffect(() => {
    if (!gate) {
      shown.current = false;
      return;
    }
    if (onCall) {
      shown.current = true;
      return;
    }
    const t = setTimeout(closeGate, shown.current ? 300 : 20_000);
    return () => clearTimeout(t);
  }, [gate, onCall]);

  const inGroup = !!group && (group.phase === 'active' || group.phase === 'joining');
  const live = inGroup || (!!call && call.phase !== 'ended' && call.phase !== 'incoming');
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [live]);

  if (!live || path === '/call' || path === '/group-call') return null;
  const since = inGroup ? group.connectedAt : call?.connectedAt;
  const secs = since ? Math.floor((Date.now() - since) / 1000) : null;
  return (
    <Pressable
      style={[styles.bar, { paddingTop: insets.top + 4 }]}
      onPress={() => router.push(inGroup ? '/group-call' : '/call')}
      accessibilityLabel="العودة للمكالمة"
    >
      <Ionicons name="call" size={16} color="#fff" />
      <Text style={styles.text}>العودة للمكالمة{secs !== null ? ` · ${mmss(secs)}` : ''}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
    paddingBottom: 6,
    backgroundColor: '#16A34A',
  },
  text: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
