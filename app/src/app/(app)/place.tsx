import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useChatEngine } from '@/chat/ChatProvider';
import { startLive } from '@/chat/cloud/live-share';
import { LIVE_CHOICES } from '@/chat/kinds';
import { Button } from '@/components/Button';
import { Here, locate } from '@/components/map/locate';
import { MapView } from '@/components/map/MapView';
import { Sheet } from '@/components/Sheet';
import { LockGate } from '@/components/lock/LockGate';
import { confirm, notice } from '@/lib/confirm';
import { colors, spacing } from '@/theme';
import { KayfPlace } from '@modules/kayf-place';

/** 📎 «الموقع»: where I am on the map; send it once, or live for a while. */
export default function PlaceScreen() {
  const { peer } = useLocalSearchParams<{ peer: string }>();
  const engine = useChatEngine();
  const [here, setHere] = useState<Here | null>(null);
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const saved = engine?.isSaved(peer) ?? false;

  const find = () => {
    setFailed(false);
    void locate().then((h) => (h ? setHere(h) : setFailed(true)));
  };
  // Once, when it opens.
  useEffect(find, []);

  function sendOnce() {
    if (!here || !engine) return;
    engine.sendKind(peer, { place: here }, { kind: 'place', text: '📍 موقع', body: { place: here } });
    router.back();
  }

  async function goLive(minutes: number) {
    if (!here || !engine) return;
    const name = engine.friend(peer)?.name ?? 'صديقك';
    const label = LIVE_CHOICES.find((c) => c.minutes === minutes)!.label;
    const ok = await confirm(
      'موقع مباشر',
      `${name} بيشوف مكانك وأنت تتحرك لمدة ${label}، حتى لو طلعت من التطبيق. تقدر توقفه أي وقت من الإشعار أو من المحادثة.`,
      [{ label: 'مشاركة', value: 'yes' }],
    );
    if (!ok) return;
    setBusy(true);
    try {
      engine.sent(peer, await startLive(peer, here, minutes));
      router.back();
    } catch {
      notice('ما بدأت المشاركة', 'تأكد من الإنترنت وحاول مرة ثانية');
    } finally {
      setBusy(false);
    }
  }

  return (
    <LockGate peer={peer}>
      <View style={styles.safe}>
        <Stack.Screen options={{ title: 'إرسال الموقع' }} />
        <View style={{ flex: 1 }}>
          {here ? (
            <MapView center={here} zoom={16} markers={[{ key: 'me', ...here }]} />
          ) : (
            <View style={styles.wait}>
              {failed ? (
                <Button title="حاول مرة ثانية" icon="refresh" onPress={find} />
              ) : (
                <>
                  <ActivityIndicator color={colors.primaryLight} size="large" />
                  <Text style={styles.text}>نحدد موقعك…</Text>
                </>
              )}
            </View>
          )}
        </View>
        <View style={styles.actions}>
          <Button
            title={here?.acc ? `إرسال موقعي الحالي (دقة ${here.acc} م)` : 'إرسال موقعي الحالي'}
            icon="location"
            onPress={sendOnce}
            disabled={!here}
          />
          {KayfPlace && !saved ? (
            <Button
              title="مشاركة الموقع المباشر"
              icon="navigate"
              variant="secondary"
              onPress={() => setChoosing(true)}
              disabled={!here || busy}
            />
          ) : null}
        </View>
        <Sheet
          visible={choosing}
          title="مشاركة موقعك المباشر لمدة"
          options={LIVE_CHOICES.map((c) => ({ key: String(c.minutes), label: c.label, icon: 'time-outline' }))}
          onPick={(k) => void goLive(Number(k))}
          onClose={() => setChoosing(false)}
        />
      </View>
    </LockGate>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  wait: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  text: { color: colors.textMuted, fontSize: 15 },
  actions: { padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.sm },
});
