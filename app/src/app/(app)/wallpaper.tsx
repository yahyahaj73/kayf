import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useChatEngine, useWallpaper } from '@/chat/ChatProvider';
import type { Wallpaper } from '@/chat/engine';
import { SHARED } from '@/chat/engine/wallpapers';
import { bytesOf } from '@/chat/media/pick';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { DESIGNS, GRADIENTS, MIX_COLORS } from '@/components/wallpaper/designs';
import { WallpaperView } from '@/components/wallpaper/WallpaperView';
import { confirm, notice } from '@/lib/confirm';
import { alignRight, colors, radius, spacing } from '@/theme';

type Tab = 'design' | 'colors' | 'photo';
const DIMS = [0, 0.2, 0.4, 0.6];

/**
 * «خلفية المحادثة»: `?peer=` sets it for one chat (and asks whether the friend
 * gets it too), without it sets the default for every chat (only mine).
 */
export default function WallpaperScreen() {
  const { peer } = useLocalSearchParams<{ peer?: string }>();
  const engine = useChatEngine();
  // A chat without its own wallpaper starts from the default.
  const fallback = useWallpaper(null);
  const theirs = peer ? (engine?.walls?.of(peer) ?? null) : null;
  const current = (peer && theirs ? engine?.wallpapers?.resolved(peer) : engine?.wallpapers?.get(peer ?? null)) ?? null;
  const [draft, setDraft] = useState<Wallpaper | null>(current ?? (peer ? fallback : null));
  const [tab, setTab] = useState<Tab>(
    current?.kind === 'photo' ? 'photo' : current?.kind === 'gradient' ? 'colors' : 'design',
  );
  const [mix, setMix] = useState<[string, string]>(
    draft?.kind === 'gradient' ? draft.colors : [MIX_COLORS[22]!, MIX_COLORS[0]!],
  );
  const [busy, setBusy] = useState(false);

  async function pickPhoto() {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false });
    const a = r.canceled ? null : r.assets[0];
    if (!a || !engine?.wallpapers) return;
    setBusy(true);
    try {
      const MAX = 1440;
      const resize = a.width >= a.height ? { width: Math.min(a.width, MAX) } : { height: Math.min(a.height, MAX) };
      const small = await ImageManipulator.manipulateAsync(a.uri, [{ resize }], {
        compress: 0.8,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const id = await engine.wallpapers.savePhoto(await bytesOf(small.uri));
      setDraft({ kind: 'photo', id, dim: 0.2 });
    } finally {
      setBusy(false);
    }
  }

  async function apply(w: Wallpaper | null) {
    if (!engine?.wallpapers) return;
    let both = false;
    // What the friend put here can't be sent back to them.
    const own = !(w?.kind === 'photo' && w.id.startsWith(SHARED));
    if (peer && w && own && !engine.friend(peer)?.deleted) {
      const name = engine.friend(peer)?.name ?? 'صديقك';
      const a = await confirm(`تطبيقها عند ${name} بعد؟`, '', [
        { label: 'نعم، للطرفين', value: 'both' },
        { label: 'لا، لي أنا بس', value: 'me' },
      ]);
      if (!a) return;
      both = a === 'both';
    }
    setBusy(true);
    try {
      if (own) {
        // My choice takes the place of what the friend had put here.
        if (peer) await engine.walls.drop(peer);
        await engine.wallpapers.set(peer ?? null, w);
      }
      if (peer && w && both) await engine.walls.send(peer, w);
      router.back();
    } catch {
      notice('ما اكتمل التطبيق', 'تأكد من الإنترنت وحاول مرة ثانية');
    } finally {
      setBusy(false);
    }
  }

  const setMixAt = (i: 0 | 1, c: string) => {
    const next: [string, string] = i === 0 ? [c, mix[1]] : [mix[0], c];
    setMix(next);
    setDraft({ kind: 'gradient', colors: next });
  };

  const tabBtn = (t: Tab, label: string) => (
    <Pressable
      key={t}
      onPress={() => setTab(t)}
      style={[styles.tab, tab === t && styles.tabOn]}
      accessibilityRole="tab"
      accessibilityState={{ selected: tab === t }}
    >
      <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>{label}</Text>
    </Pressable>
  );

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: peer ? 'خلفية هذه المحادثة' : 'خلفية المحادثات' }} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.preview}>
          <WallpaperView wallpaper={draft} />
          <View style={[styles.bubble, styles.theirs]}>
            <Text style={styles.bubbleText}>هلا! شرايك بالخلفية؟</Text>
          </View>
          <View style={[styles.bubble, styles.mine]}>
            <Text style={styles.bubbleText}>حلوة 👌</Text>
          </View>
        </View>

        <View style={styles.tabs}>
          {tabBtn('design', 'تصاميم كيف')}
          {tabBtn('colors', 'ألوان')}
          {tabBtn('photo', 'صورة')}
        </View>

        {tab === 'design' && (
          <View style={styles.grid}>
            {DESIGNS.map((d) => {
              const on = draft?.kind === 'design' && draft.key === d.key;
              return (
                <Pressable
                  key={d.key}
                  onPress={() => setDraft({ kind: 'design', key: d.key })}
                  style={[styles.thumb, on && styles.thumbOn]}
                  accessibilityLabel={d.label}
                >
                  <WallpaperView wallpaper={{ kind: 'design', key: d.key }} />
                  <Text style={styles.thumbLabel}>{d.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {tab === 'colors' && (
          <>
            <View style={styles.grid}>
              {GRADIENTS.map((g) => {
                const on = draft?.kind === 'gradient' && draft.colors[0] === g[0] && draft.colors[1] === g[1];
                return (
                  <Pressable
                    key={g.join()}
                    onPress={() => {
                      setMix(g);
                      setDraft({ kind: 'gradient', colors: g });
                    }}
                    style={[styles.thumb, styles.thumbSmall, on && styles.thumbOn]}
                  >
                    <LinearGradient
                      colors={g}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.section}>امزج لونين</Text>
            {([0, 1] as const).map((i) => (
              <View key={i}>
                <Text style={styles.mixLabel}>{i === 0 ? 'اللون الأول' : 'اللون الثاني'}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatches}>
                  {MIX_COLORS.map((c) => (
                    <Pressable
                      key={c}
                      onPress={() => setMixAt(i, c)}
                      style={[styles.swatch, { backgroundColor: c }, mix[i] === c && styles.swatchOn]}
                      accessibilityLabel={c}
                    />
                  ))}
                </ScrollView>
              </View>
            ))}
          </>
        )}

        {tab === 'photo' && (
          <View style={{ gap: spacing.md }}>
            <Button
              title="اختيار من المعرض"
              icon="images-outline"
              variant="secondary"
              onPress={pickPhoto}
              loading={busy}
            />
            {draft?.kind === 'photo' && (
              <>
                <Text style={styles.section}>التعتيم</Text>
                <View style={styles.dims}>
                  {DIMS.map((d) => (
                    <Pressable
                      key={d}
                      onPress={() => setDraft({ ...draft, dim: d })}
                      style={[styles.dim, draft.dim === d && styles.tabOn]}
                    >
                      <Text style={[styles.tabText, draft.dim === d && styles.tabTextOn]}>{Math.round(d * 100)}%</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </View>
        )}

        <View style={styles.actions}>
          <Button title="تطبيق" icon="checkmark" onPress={() => void apply(draft)} loading={busy} disabled={!draft} />
          {peer ? (
            <Button
              title="استخدام الخلفية الافتراضية"
              variant="ghost"
              onPress={() => void apply(null)}
              disabled={busy || !current}
            />
          ) : (
            <Button title="بدون خلفية" variant="ghost" onPress={() => void apply(null)} disabled={busy || !current} />
          )}
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
  preview: {
    height: 220,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.background,
    justifyContent: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bubble: { maxWidth: '70%', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: 8 },
  theirs: { alignSelf: 'flex-end', backgroundColor: colors.surface },
  mine: { alignSelf: 'flex-start', backgroundColor: colors.primary },
  bubbleText: { color: '#fff', fontSize: 15 },
  note: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  tabs: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm },
  tab: {
    flex: 1,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  tabOn: { backgroundColor: colors.primary },
  tabText: { color: colors.textMuted, fontSize: 14 },
  tabTextOn: { color: '#fff', fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center', marginTop: spacing.sm },
  thumb: {
    width: 96,
    height: 150,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    justifyContent: 'flex-end',
  },
  thumbSmall: { width: 72, height: 110 },
  thumbOn: { borderColor: colors.primaryLight },
  thumbLabel: {
    color: '#fff',
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  section: {
    color: colors.primaryLight,
    fontSize: 14,
    fontWeight: '700',
    textAlign: alignRight,
    marginTop: spacing.md,
  },
  mixLabel: { color: colors.textMuted, fontSize: 13, textAlign: alignRight, marginTop: spacing.xs },
  swatches: { gap: spacing.sm, paddingVertical: spacing.sm },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: colors.border },
  swatchOn: { borderColor: '#fff', borderWidth: 3 },
  dims: { flexDirection: 'row', gap: spacing.xs },
  dim: {
    flex: 1,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  actions: { gap: spacing.sm, marginTop: spacing.lg },
});
