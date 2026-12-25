import { useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { GroupEnd } from '@/calls/group';
import { rtc } from '@/calls/rtc';
import { useGroupCall } from '@/chat/ChatProvider';
import { Avatar } from '@/components/Avatar';
import { AddPeople, GROUP_ERROR } from '@/components/calls/AddPeople';
import { CallButton } from '@/components/calls/CallButton';
import { CallControls, RingingControls } from '@/components/calls/CallControls';
import { CallVideo } from '@/components/calls/CallVideo';
import { mmss } from '@/components/calls/CallWatcher';
import { useNoShare } from '@/security/useNoShare';
import { colors, spacing } from '@/theme';

const END: Record<GroupEnd, string> = {
  left: 'طلعت من المكالمة',
  alone: 'انتهت المكالمة',
  missed: 'مكالمة فائتة',
  mic: 'اسمح لـ«كيف» باستخدام المايكروفون',
  off: GROUP_ERROR.off!,
  paused: GROUP_ERROR.paused!,
  full: GROUP_ERROR.full!,
  privacy: GROUP_ERROR.privacy!,
  failed: GROUP_ERROR.failed!,
};

interface Tile {
  key: string;
  id: string;
  name: string;
  me?: boolean;
  muted?: boolean;
  screen?: boolean;
  ringing?: boolean;
  talking?: boolean;
}

const KEEP_AWAKE = 'kayf-group-call';

/** A group call: a grid of up to 8 people; a purple frame around whoever talks. */
export default function GroupCallScreen() {
  const { engine, group, call } = useGroupCall();
  const [, tick] = useState(0);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (call) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [call]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => call?.phase === 'incoming');
    return () => sub.remove();
  }, [call?.phase]);

  const awake = call?.phase === 'active' && call.video;
  useEffect(() => {
    if (!awake) return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    return () => void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
  }, [awake]);

  // «تعطيل المشاركة» with anyone in the call protects the whole screen.
  useNoShare(
    'group-call',
    (call?.room.members ?? []).map((m) => m.id).filter((id) => id !== engine?.userId),
  );

  if (!call || !group || !engine) return <View style={styles.root} />;
  const mine = engine.userId;
  const members = call.room.members;
  const host = call.from
    ? group.nameOf({ id: call.from, name: members.find((m) => m.id === call.from)?.name ?? '' })
    : '';
  const secs = call.connectedAt ? Math.floor((Date.now() - call.connectedAt) / 1000) : 0;

  if (call.phase === 'incoming' || call.phase === 'ended') {
    const others = members.map((m) => group.nameOf(m)).join('، ');
    return (
      <View style={styles.root}>
        <Stack.Screen options={{ headerShown: false }} />
        <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
          <View style={styles.center}>
            <View style={styles.people}>
              {members.slice(0, 4).map((m) => (
                <Avatar key={m.id} name={group.nameOf(m)} size={76} id={m.id} {...look(m.id)} />
              ))}
            </View>
            <Text style={styles.title}>
              {call.phase === 'ended'
                ? END[call.end ?? 'alone']
                : `${host} يدعوك إلى مكالمة ${call.video ? 'فيديو ' : ''}جماعية`}
            </Text>
            {call.phase === 'incoming' && <Text style={styles.sub}>{others}</Text>}
          </View>
          {call.phase === 'ended' ? (
            <View style={styles.row}>
              <CallButton icon="close" label="إغلاق" onPress={() => group.dismiss()} />
            </View>
          ) : (
            <RingingControls
              video={!!call.video}
              onAnswer={(cam) => void group.accept(cam)}
              onDecline={() => void group.decline()}
            />
          )}
        </SafeAreaView>
      </View>
    );
  }

  function look(id: string) {
    const f = engine!.friend(id);
    return { v: f?.avatarV, color: f?.color };
  }

  const tiles: Tile[] = [
    ...members
      .filter((m) => m.id !== mine)
      .map((m) => ({
        key: m.id,
        id: m.id,
        name: group.nameOf(m),
        muted: m.muted,
        talking: call.talking.includes(m.id),
        screen: m.screen,
      })),
    ...call.room.ringing.map((r) => ({ key: r.id, id: r.id, name: group.nameOf(r), ringing: true })),
    { key: mine, id: mine, name: 'أنت', me: true, muted: call.muted },
  ];
  const cols = tiles.length <= 2 ? 1 : 2;
  const rows: Tile[][] = [];
  for (let i = 0; i < tiles.length; i += cols) rows.push(tiles.slice(i, i + cols));

  const tile = (t: Tile) => {
    const video = t.me ? (call.cam && !call.screen ? group.localVideo : null) : t.ringing ? null : group.videoOf(t.id);
    return (
      <View
        key={t.key}
        style={[styles.tile, t.talking && styles.talking]}
        accessible
        accessibilityLabel={`${t.name}${t.ringing ? '، يرن' : t.muted ? '، المايك مقفول' : ''}`}
      >
        {video ? (
          <CallVideo
            stream={video}
            mirror={!!t.me && group.frontCamera}
            whole={t.screen}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View style={t.ringing && { opacity: 0.45 }}>
            <Avatar name={t.name} size={cols === 1 ? 96 : 72} id={t.id} {...look(t.id)} />
          </View>
        )}
        <View style={styles.tag}>
          {t.muted ? <Ionicons name="mic-off" size={13} color="#fff" /> : null}
          <Text style={styles.tagText} numberOfLines={1}>
            {t.ringing ? `${t.name} · يرن…` : t.name}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false }} />
      <AddPeople
        visible={adding}
        inside={tiles.filter((t) => !t.me).map((t) => t.id)}
        onClose={() => setAdding(false)}
        onAdd={(ids) => group.invite(ids)}
      />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.top}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            hitSlop={12}
            accessibilityLabel="تصغير المكالمة"
          >
            <Ionicons name="chevron-down" size={28} color="#fff" />
          </Pressable>
          <Text style={styles.time}>
            {call.phase === 'joining' ? 'جاري الربط…' : `${members.length} أشخاص · ${mmss(secs)}`}
          </Text>
          <View style={{ width: 28 }} />
        </View>
        <View style={styles.grid}>
          {rows.map((r) => (
            <View key={r[0]!.key} style={styles.gridRow}>
              {r.map(tile)}
            </View>
          ))}
        </View>
        {call.camError ? <Text style={styles.sub}>اسمح لـ«كيف» باستخدام الكاميرا من إعدادات الجوال</Text> : null}
        {call.screen ? <Text style={styles.sub}>الكل يشوف شاشتك الآن</Text> : null}
        <CallControls
          muted={call.muted}
          camera={call.cam && !call.screen}
          screen={call.screen}
          endLabel="خروج"
          onEnd={() => void group.leave()}
          onMute={() => group.setMuted(!call.muted)}
          onCamera={() => void group.setCamera(!call.cam || call.screen)}
          onFlip={() => void group.flipCamera()}
          onScreen={
            call.phase === 'active' && rtc.canShareScreen ? () => void group.setScreen(!call.screen) : undefined
          }
          onAdd={() => setAdding(true)}
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0E0B1A' },
  safe: { flex: 1, paddingHorizontal: spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.sm },
  time: { color: '#fff', fontSize: 15, fontWeight: '600' },
  grid: { flex: 1, gap: spacing.sm, paddingVertical: spacing.sm },
  gridRow: { flex: 1, flexDirection: 'row', gap: spacing.sm },
  tile: {
    flex: 1,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#1E1836',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: 'transparent',
  },
  talking: { borderColor: colors.primary },
  tag: {
    position: 'absolute',
    bottom: 8,
    start: 8,
    maxWidth: '85%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  tagText: { color: '#fff', fontSize: 13, fontWeight: '600', flexShrink: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  people: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  title: { color: '#fff', fontSize: 22, fontWeight: '800', textAlign: 'center' },
  sub: { color: 'rgba(255,255,255,0.8)', fontSize: 14, textAlign: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: spacing.sm },
});
