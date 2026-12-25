import { Linking, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useMessages } from '@/chat/ChatProvider';
import { Button } from '@/components/Button';
import { liveLine } from '@/components/chat/kinds/PlaceCard';
import { LockGate } from '@/components/lock/LockGate';
import { mapsLink } from '@/components/map/geo';
import { MapView } from '@/components/map/MapView';
import { notice } from '@/lib/confirm';
import { colors, spacing } from '@/theme';

/** A place from a chat on the whole screen; a live one moves by itself. */
export default function MapScreen() {
  const { peer, id } = useLocalSearchParams<{ peer: string; id: string }>();
  const { engine, messages } = useMessages(peer);
  const m = messages?.find((x) => x.id === id);
  const p = m?.place;
  const name = m?.mine ? 'أنت' : (engine?.friend(peer)?.name ?? '');
  const live = !!p?.live && !p.live.ended && p.live.until > Date.now();

  return (
    <LockGate peer={peer}>
      <View style={styles.safe}>
        <Stack.Screen options={{ title: p?.live ? `موقع ${name} المباشر` : 'الموقع' }} />
        {p && !p.live?.ended ? (
          <MapView
            center={p}
            zoom={16}
            follow={live}
            markers={[{ key: 'p', lat: p.lat, lng: p.lng, acc: p.acc, letter: p.live ? name.charAt(0) : undefined }]}
          />
        ) : (
          <View style={styles.none}>
            <Text style={styles.text}>{messages ? 'انتهت مشاركة الموقع' : '…'}</Text>
          </View>
        )}
        {p && !p.live?.ended ? (
          <View style={styles.bottom}>
            {p.live ? <Text style={styles.text}>{liveLine(p.live)}</Text> : null}
            <Button title="فتح في خرائط Google" icon="map" onPress={() => void Linking.openURL(mapsLink(p))} />
            {live && m?.mine ? (
              <Button
                title="إيقاف المشاركة"
                icon="stop-circle"
                variant="danger"
                onPress={() =>
                  void engine
                    ?.stopLive(peer, m.id)
                    .catch(() => notice('ما اكتمل الإيقاف', 'تأكد من الإنترنت وحاول مرة ثانية'))
                }
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </LockGate>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  none: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  text: { color: colors.textMuted, fontSize: 15, textAlign: 'center' },
  bottom: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
});
