import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine } from '@/chat/ChatProvider';
import type { ChatMessage } from '@/chat/engine';
import type { Place } from '@/chat/kinds';
import { MapView } from '@/components/map/MapView';
import { notice } from '@/lib/confirm';
import { clock } from '@/lib/time';
import { alignRight, colors, radius, spacing } from '@/theme';

/** «حتى 9:30 م · تحدّث قبل 3 د». */
export function liveLine(live: NonNullable<Place['live']>) {
  const min = Math.floor((Date.now() - live.at) / 60_000);
  return `حتى ${clock(live.until)} · تحدّث ${min < 1 ? 'الآن' : `قبل ${min} د`}`;
}

/** A place in a chat: a small map (tap = whole screen); live ones with «إيقاف المشاركة». */
export function PlaceCard({ m, onLongPress }: { m: ChatMessage; onLongPress?: () => void }) {
  const engine = useChatEngine();
  const p = m.place!;
  const over = !!p.live && (p.live.ended || p.live.until <= Date.now());
  if (over)
    return (
      <View style={styles.over}>
        <Ionicons name="location-outline" size={22} color={colors.textMuted} />
        <Text style={styles.muted}>انتهت مشاركة الموقع المباشر</Text>
      </View>
    );
  const name = m.mine ? 'أنت' : (engine?.friend(m.peer)?.name ?? '');
  return (
    <View style={{ width: 250 }}>
      <Pressable
        onPress={() => router.push(`/map/${m.peer}/${m.id}`)}
        onLongPress={onLongPress}
        style={styles.map}
        accessibilityRole="button"
        accessibilityLabel={p.live ? 'موقع مباشر، افتح الخريطة' : 'موقع، افتح الخريطة'}
      >
        <MapView
          still
          center={p}
          zoom={15}
          markers={[{ key: 'p', lat: p.lat, lng: p.lng, letter: p.live ? name.charAt(0) : undefined }]}
        />
        {/* The map takes no touches of its own here. */}
        <View style={StyleSheet.absoluteFill} />
      </Pressable>
      {p.live ? (
        <>
          <Text style={styles.title}>📡 موقع مباشر</Text>
          <Text style={styles.muted}>{liveLine(p.live)}</Text>
          {m.mine && m.sid ? (
            <Pressable
              onPress={() =>
                void engine
                  ?.stopLive(m.peer, m.id)
                  .catch(() => notice('ما اكتمل الإيقاف', 'تأكد من الإنترنت وحاول مرة ثانية'))
              }
              style={styles.stop}
              accessibilityRole="button"
            >
              <Text style={styles.stopText}>إيقاف المشاركة</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  map: { height: 150, borderRadius: radius.sm, overflow: 'hidden' },
  title: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: alignRight, marginTop: 6 },
  muted: { color: 'rgba(255,255,255,0.7)', fontSize: 13, textAlign: alignRight },
  over: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4 },
  stop: {
    alignItems: 'center',
    paddingVertical: 8,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.15)',
  },
  stopText: { color: '#FF8A80', fontSize: 15, fontWeight: '700' },
});
