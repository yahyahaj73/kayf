import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, Stack } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { CallEnd, CallState } from '@/chat/engine';
import { useCall } from '@/chat/ChatProvider';
import { rtc } from '@/calls/rtc';
import { Avatar } from '@/components/Avatar';
import { CallVideo } from '@/components/calls/CallVideo';
import { mmss } from '@/components/calls/CallWatcher';
import { SmallVideo } from '@/components/calls/SmallVideo';
import { AddPeople } from '@/components/calls/AddPeople';
import { CallButton } from '@/components/calls/CallButton';
import { CallControls, RingingControls } from '@/components/calls/CallControls';
import { profileColor } from '@/profile/colors';
import { useNoShare } from '@/security/useNoShare';
import { spacing } from '@/theme';

const END_TEXT: Record<CallEnd, string> = {
  hangup: 'انتهت المكالمة',
  rejected: 'لم يرد',
  busy: 'مشغول بمكالمة ثانية',
  missed: 'مكالمة فائتة',
  no_answer: 'لم يرد',
  cancelled: 'ألغيت المكالمة',
  failed: 'تعذّر الاتصال',
  paused: 'المكالمات غير متاحة حالياً',
  mic: 'اسمح لـ«كيف» باستخدام المايكروفون',
  privacy: 'لا يمكنك الاتصال بهذا الحساب بسبب إعدادات الخصوصية',
};

function statusText(c: CallState, secs: number | null) {
  if (c.phase === 'ended') return c.end === 'rejected' && !c.out ? 'رفضت المكالمة' : END_TEXT[c.end ?? 'hangup'];
  if (c.phase === 'incoming') return c.video ? 'مكالمة فيديو واردة…' : 'مكالمة صوتية واردة…';
  if (c.phase === 'outgoing') return c.ringing ? 'يرن…' : 'جاري الاتصال…';
  if (c.phase === 'connecting') return 'جاري الربط…';
  if (c.weak) return 'الاتصال ضعيف، جاري إعادة الربط…';
  return secs !== null ? mmss(secs) : '';
}

const KEEP_AWAKE = 'kayf-video-call';

/**
 * The call screen, like Telegram's: photo, name, status, 4 emoji, buttons.
 * Video: the friend fills the screen, me in a small picture that can be moved
 * (tap it to swap). The buttons hide after a few seconds; a tap brings them back.
 */
export default function CallScreen() {
  const { engine, call } = useCall();
  const [, tick] = useState(0);
  const [emojiInfo, setEmojiInfo] = useState(false);
  const [adding, setAdding] = useState(false);
  const [swapped, setSwapped] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [touched, setTouched] = useState(0);
  const watching = call?.phase === 'active' && call.theirCam;
  useNoShare('call', call ? [call.peer] : []);
  const anyVideo = !!call && call.phase !== 'ended' && (call.cam || call.theirCam);

  // Only while the friend's picture shows: hide the buttons after 4 s.
  useEffect(() => {
    setHidden(false);
    if (!watching) return;
    const t = setTimeout(() => setHidden(true), 4000);
    return () => clearTimeout(t);
  }, [watching, touched]);

  // The screen stays on during a video call.
  useEffect(() => {
    if (!anyVideo) return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    return () => void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
  }, [anyVideo]);

  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // No call (closed after the end): leave the screen.
  useEffect(() => {
    if (!call) {
      // It became a group call.
      if (engine?.group.busy) router.replace('/group-call');
      else if (router.canGoBack()) router.back();
      else router.replace('/');
    }
  }, [call, engine]);

  // Android back: keep the call, go back to the app (the green bar brings it back).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (call?.phase === 'incoming') return true;
      return false;
    });
    return () => sub.remove();
  }, [call?.phase]);

  if (!call || !engine) return <View style={styles.root} />;
  const f = engine.friend(call.peer);
  const name = f?.name ?? '';
  const c = profileColor(f?.color);
  const secs = call.connectedAt ? Math.floor((Date.now() - call.connectedAt) / 1000) : null;
  const calls = engine.calls;

  const mine = call.cam && !call.screen ? calls.localVideo : null;
  const theirs = call.theirCam && call.phase === 'active' ? calls.remoteVideo : null;
  // Before the friend answers, my picture fills the screen.
  const alone = !theirs && call.phase !== 'active' ? mine : null;
  const big = theirs ? (swapped && mine ? mine : theirs) : alone;
  const small = big === mine ? theirs : mine;
  const mirrored = (st: typeof mine) => st === mine && calls.frontCamera;

  const touch = (run: () => void) => () => {
    setTouched((x) => x + 1);
    run();
  };
  const mutedSign = call.theirMuted ? (
    <Ionicons name="mic-off" size={theirs ? 17 : 24} color="#fff" accessibilityLabel={`${name} كاتم المايك`} />
  ) : null;

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <LinearGradient colors={c.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={['rgba(0,0,0,0.15)', 'rgba(0,0,0,0.55)']} style={StyleSheet.absoluteFill} />
      {big ? (
        <>
          <CallVideo
            key={big === mine ? 'mine' : 'theirs'}
            stream={big}
            mirror={mirrored(big)}
            whole={big === theirs && call.theirScreen}
            style={StyleSheet.absoluteFill}
          />
          {!hidden && (
            <LinearGradient
              colors={['rgba(0,0,0,0.55)', 'transparent', 'transparent', 'rgba(0,0,0,0.65)']}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
          )}
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => (hidden ? setTouched((x) => x + 1) : watching && setHidden(true))}
            accessibilityLabel={hidden ? 'إظهار الأزرار' : 'إخفاء الأزرار'}
          />
        </>
      ) : null}
      {small ? (
        <SmallVideo
          key={small === mine ? 'small-mine' : 'small-theirs'}
          stream={small}
          mirror={mirrored(small)}
          onPress={() => theirs && setSwapped(!swapped)}
        />
      ) : null}
      <AddPeople
        visible={adding}
        inside={[call.peer]}
        onClose={() => setAdding(false)}
        onAdd={(ids) => engine.group.addToCall(ids)}
      />
      {/* The buttons are hidden: the muted sign stays. */}
      {hidden && call.theirMuted ? (
        <SafeAreaView style={styles.mutedChipWrap} edges={['top']} pointerEvents="none">
          <View style={styles.mutedChip}>
            <Text style={styles.whoName} numberOfLines={1}>
              {name}
            </Text>
            {mutedSign}
          </View>
        </SafeAreaView>
      ) : null}
      {!hidden && (
        <SafeAreaView style={styles.safe} edges={['top', 'bottom']} pointerEvents="box-none">
          <View style={styles.top} pointerEvents="box-none">
            {call.phase !== 'incoming' && call.phase !== 'ended' ? (
              <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="تصغير المكالمة">
                <Ionicons name="chevron-down" size={28} color="#fff" />
              </Pressable>
            ) : (
              <View />
            )}
            {theirs ? (
              <View style={styles.who} pointerEvents="none">
                <View style={styles.nameRow}>
                  <Text style={styles.whoName} numberOfLines={1}>
                    {name}
                  </Text>
                  {mutedSign}
                </View>
                <Text style={styles.whoTime}>{statusText(call, secs)}</Text>
              </View>
            ) : null}
            <View style={styles.lock}>
              <Ionicons name="lock-closed" size={12} color="rgba(255,255,255,0.8)" />
              <Text style={styles.lockText}>مشفّرة من طرف لطرف</Text>
            </View>
          </View>

          {call.emoji ? (
            <Pressable
              style={styles.emojiRow}
              onPress={() => setEmojiInfo(!emojiInfo)}
              accessibilityLabel="رموز التحقق"
            >
              <Text style={styles.emoji}>{call.emoji.join(' ')}</Text>
            </Pressable>
          ) : (
            <View style={styles.emojiRow} />
          )}
          {emojiInfo && call.emoji ? (
            <Text style={styles.emojiInfo}>
              إذا كانت نفس الرموز الأربعة عند {name}، فالمكالمة مشفّرة ومحد يقدر يتنصّت عليها.
            </Text>
          ) : null}

          <View style={styles.center} pointerEvents="none">
            {theirs ? null : (
              <>
                {alone ? null : <Avatar name={name || '؟'} size={128} id={call.peer} v={f?.avatarV} color={f?.color} />}
                <View style={[styles.nameRow, { marginTop: spacing.md }]}>
                  <Text style={styles.name} numberOfLines={1}>
                    {name}
                  </Text>
                  {mutedSign}
                </View>
                <Text style={styles.status}>{statusText(call, secs)}</Text>
              </>
            )}
            {call.screen ? <Text style={styles.camError}>{name} يشوف شاشتك الآن</Text> : null}
            {call.camError ? (
              <Text style={styles.camError}>اسمح لـ«كيف» باستخدام الكاميرا من إعدادات الجوال</Text>
            ) : null}
          </View>

          {call.phase === 'incoming' ? (
            <RingingControls
              video={call.video}
              onAnswer={(cam) => void calls.accept(cam)}
              onDecline={() => void calls.reject()}
            />
          ) : call.phase === 'ended' ? (
            <View style={styles.row}>
              <CallButton icon="close" label="إغلاق" onPress={() => calls.dismiss()} />
            </View>
          ) : (
            <CallControls
              muted={call.muted}
              camera={call.canVideo ? call.cam && !call.screen : null}
              screen={call.screen}
              endLabel="إنهاء"
              onEnd={() => void calls.hangup()}
              onMute={touch(() => calls.setMuted(!call.muted))}
              onTouch={touch(() => undefined)}
              onCamera={touch(() => void calls.setCamera(!call.cam || call.screen))}
              onFlip={touch(() => void calls.flipCamera())}
              onScreen={
                call.phase === 'active' && call.canVideo && rtc.canShareScreen
                  ? touch(() => void calls.setScreen(!call.screen))
                  : undefined
              }
              onAdd={call.phase === 'active' ? touch(() => setAdding(true)) : undefined}
            />
          )}
        </SafeAreaView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0E0B1A' },
  safe: { flex: 1, paddingHorizontal: spacing.lg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: spacing.sm },
  lock: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lockText: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  emojiRow: { alignItems: 'center', minHeight: 44, justifyContent: 'center', marginTop: spacing.md },
  emoji: { fontSize: 30, letterSpacing: 4 },
  emojiInfo: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 13,
    backgroundColor: 'rgba(0,0,0,0.35)',
    padding: spacing.sm,
    borderRadius: 12,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  name: { color: '#fff', fontSize: 28, fontWeight: '800', flexShrink: 1 },
  status: { color: 'rgba(255,255,255,0.85)', fontSize: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-around', paddingBottom: spacing.lg },
  who: { flex: 1, alignItems: 'center', paddingHorizontal: spacing.sm },
  whoName: { color: '#fff', fontSize: 17, fontWeight: '800', flexShrink: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, maxWidth: '100%' },
  mutedChipWrap: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  mutedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '80%',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  whoTime: { color: 'rgba(255,255,255,0.85)', fontSize: 13 },
  camError: {
    color: '#fff',
    fontSize: 13,
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 12,
    padding: spacing.sm,
    overflow: 'hidden',
  },
});
