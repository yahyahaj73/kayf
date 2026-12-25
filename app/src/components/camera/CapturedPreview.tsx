import { ComponentProps, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { KayfMedia } from '@modules/kayf-media';
import { useSounds } from '@/chat/ChatProvider';
import { prepareForListening } from '@/chat/media/playback';
import { Picked } from '@/chat/media/types';
import { CropTool } from '@/components/editor/CropTool';
import { CutTool } from '@/components/editor/CutTool';
import { DrawTool } from '@/components/editor/DrawTool';
import { LayerView } from '@/components/editor/LayerView';
import { LinkSheet, ModeSheet, TimerSheet } from '@/components/editor/SmallSheets';
import { StickerSheet } from '@/components/editor/StickerSheet';
import { Strokes } from '@/components/editor/Strokes';
import { TextTool, TextValue } from '@/components/editor/TextTool';
import { exportMedia } from '@/editor/export';
import { linkHost } from '@/editor/link';
import { EditSound, Layer, layerId, Stroke } from '@/editor/types';
import { SoundSheet } from '@/sounds/SoundSheet';
import { takeNextSound } from '@/sounds/store';
import { colors, radius, spacing } from '@/theme';
import type { Captured } from '@/camera/captured';
import { applyFilter, ENHANCE } from './filters';

const OVERLAY = 'kayf-editor-overlay';
/** The browser build shows the tools only when testing (nothing can bake there). */
const CAN_EDIT = !!KayfMedia || process.env.EXPO_PUBLIC_EDIT_TEST === '1';

type Tool = 'none' | 'text' | 'draw' | 'stickers' | 'cut' | 'crop' | 'sound' | 'link' | 'timer' | 'mode';
type Icon = ComponentProps<typeof Ionicons>['name'];

/**
 * After a capture: the photo / video full screen, the editing tools down the
 * side (like Snapchat), and the caller's buttons at the bottom. `finish()`
 * makes the final file; it notes what is on the screen at once, so the caller
 * may leave the screen while it works.
 */
export function CapturedPreview({
  captured,
  onRetake,
  footer,
  canOnce = true,
}: {
  captured: Captured;
  onRetake: () => void;
  footer: (finish: () => Promise<Picked>, busy: boolean, once: boolean) => ReactNode;
  /** ① «مرة واحدة» in the side strip (not for stories). */
  canOnce?: boolean;
}) {
  const store = useSounds();
  const video = captured.kind === 'video';
  const [once, setOnce] = useState(false);
  const [hint, setHint] = useState('');
  const [labels, setLabels] = useState(true);
  const [tool, setTool] = useState<Tool>('none');
  const [root, setRoot] = useState({ w: 0, h: 0 });

  /** The full-size photo, once saved: laid over the frozen preview. */
  const [full, setFull] = useState<string | null>(null);
  const [cropped, setCropped] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [enhance, setEnhance] = useState(false);
  const [enhanced, setEnhanced] = useState<{ of: string; uri: string } | null>(null);
  const [working, setWorking] = useState(false);

  const [layers, setLayers] = useState<Layer[]>([]);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [live, setLive] = useState<Stroke | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  const [sound, setSound] = useState<EditSound | null>(() => (CAN_EDIT ? takeNextSound() : null));
  const [link, setLink] = useState<string | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    let on = true;
    void captured.full?.then((u) => on && setFull(u));
    return () => {
      on = false;
    };
  }, [captured]);
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(''), 1500);
    return () => clearTimeout(t);
  }, [hint]);
  // The tools' names show for a moment, then only the icons.
  useEffect(() => {
    const t = setTimeout(() => setLabels(false), 3500);
    return () => clearTimeout(t);
  }, []);

  // Android's back button: close the open tool, else shoot again instead of leaving.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (tool !== 'none') setTool('none');
        else onRetake();
        return true;
      });
      return () => sub.remove();
    }, [onRetake, tool]),
  );

  // ------------------------------------------------------------ the picture

  const base = cropped?.uri ?? full ?? captured.preview ?? null;
  const shown = enhance && enhanced && enhanced.of === base ? enhanced.uri : base;

  /** «التنميق»: light, contrast and colour, on the full-size photo. */
  useEffect(() => {
    if (!enhance || video || !base || enhanced?.of === base) return;
    let on = true;
    setWorking(true);
    applyFilter(base, ENHANCE, 4096)
      .then((r) => {
        if (!on) return;
        if (r) setEnhanced({ of: base, uri: r.uri });
        else setEnhance(false);
      })
      .catch(() => {
        if (!on) return;
        setEnhance(false);
        setHint('تعذّر التنميق');
      })
      .finally(() => on && setWorking(false));
    return () => {
      on = false;
      setWorking(false);
    };
  }, [enhance, base, video, enhanced?.of]);

  /** Where the picture is on the screen: all of it, or the cropped photo in the middle. */
  const stage = useMemo(() => {
    if (!cropped || !root.w) return { left: 0, top: 0, width: root.w, height: root.h };
    const k = Math.min(root.w / cropped.width, root.h / cropped.height);
    const width = cropped.width * k;
    const height = cropped.height * k;
    return { left: (root.w - width) / 2, top: (root.h - height) / 2, width, height };
  }, [cropped, root]);

  const player = useVideoPlayer(video ? (captured.preview ?? null) : null, (p) => {
    p.loop = true;
    p.play();
  });
  useEffect(() => {
    if (!video) return;
    player.muted = muted;
    player.playbackRate = speed;
  }, [player, muted, speed, video]);

  // ------------------------------------------------------------ the result

  /** Editing again after sending failed makes a new file; the same edits reuse it. */
  const result = useRef<{ key: string; file: Promise<Picked> } | null>(null);
  function finish(): Promise<Picked> {
    const drawn = layers.length > 0 || strokes.length > 0;
    const key = JSON.stringify([layers, strokes, sound, link, seconds, speed, muted, enhance, cropped, stage.width]);
    if (result.current?.key === key) return result.current.file;
    // Held now: the screen may be closed before the file is ready.
    const overlay = drawn && KayfMedia ? KayfMedia.holdOverlay(OVERLAY) : Promise.resolve(null);
    overlay.catch(() => undefined);
    const file = (async () => {
      let uri = cropped?.uri ?? (video ? captured.preview : ((await captured.full) ?? captured.preview));
      if (enhance && uri && !video)
        uri = enhanced?.of === uri ? enhanced.uri : ((await applyFilter(uri, ENHANCE, 4096))?.uri ?? uri);
      return exportMedia({
        kind: captured.kind,
        uri: uri ?? '',
        changed: !!cropped || enhance,
        overlay: await overlay,
        aspect: stage.height ? stage.width / stage.height : 0,
        speed,
        muted,
        sound,
        seconds,
        link,
        original: captured.load,
      });
    })();
    result.current = { key, file };
    file.catch(() => {
      if (result.current?.file === file) result.current = null;
    });
    return file;
  }

  // ------------------------------------------------------------ editing

  const place = (
    l:
      | { type: 'emoji'; text: string }
      | { type: 'image'; uri: string; w: number; h: number }
      | ({ type: 'text' } & TextValue),
  ) => {
    // Each new one a little lower, so they don't cover each other.
    const y = stage.height * 0.4 + (layers.length % 4) * 36;
    setLayers((all) => [...all, { ...l, id: layerId(), x: stage.width / 2, y, scale: 1, rot: 0 } as Layer]);
  };
  const edited = layers.find((l) => l.id === editing);
  const textValue: TextValue =
    edited?.type === 'text'
      ? { text: edited.text, color: edited.color, look: edited.look }
      : { text: '', color: '#FFFFFF', look: 'plain' };

  function textDone(v: TextValue) {
    if (editing)
      setLayers((all) =>
        v.text
          ? all.map((l) => (l.id === editing ? ({ ...l, ...v } as Layer) : l))
          : all.filter((l) => l.id !== editing),
      );
    else if (v.text) place({ type: 'text', ...v });
    setEditing(null);
    setTool('none');
  }

  async function cut(points: number[]) {
    if (!shown || !KayfMedia) return;
    setWorking(true);
    try {
      const s = await KayfMedia.cutSticker(shown, points, stage.width / stage.height);
      await store?.addSticker(s);
      const k = 170 / Math.max(s.width, s.height);
      place({ type: 'image', uri: s.uri, w: s.width * k, h: s.height * k });
      setTool('none');
    } catch {
      setHint('ارسم دائرة أكبر حول الشي');
      setTool('none');
    } finally {
      setWorking(false);
    }
  }

  // Dropping something on the bin deletes it.
  const binY = root.h - 130;
  const inBin = drag !== null && drag > binY;

  const tools: { key: string; icon: Icon; label: string; on?: boolean; run: () => void }[] = CAN_EDIT
    ? [
        { key: 'text', icon: 'text', label: 'العنوان', run: () => setTool('text') },
        { key: 'draw', icon: 'brush', label: 'رسم', on: strokes.length > 0, run: () => setTool('draw') },
        { key: 'stickers', icon: 'happy', label: 'الملصقات', run: () => setTool('stickers') },
        ...(video ? [] : [{ key: 'cut', icon: 'cut' as Icon, label: 'ملصق مخصّص', run: () => setTool('cut') }]),
        { key: 'sound', icon: 'musical-notes', label: 'الأصوات', on: !!sound, run: () => setTool('sound') },
        ...(video
          ? [
              {
                key: 'mode',
                icon: 'speedometer' as Icon,
                label: 'أوضاع اللقطات',
                on: speed !== 1 || muted,
                run: () => setTool('mode'),
              },
            ]
          : [
              {
                key: 'enhance',
                icon: 'color-wand' as Icon,
                label: 'التنميق',
                on: enhance,
                run: () => {
                  setHint(enhance ? 'بدون تنميق' : 'التنميق');
                  setEnhance(!enhance);
                },
              },
              { key: 'crop', icon: 'crop' as Icon, label: 'قص وتدوير', on: !!cropped, run: () => setTool('crop') },
            ]),
        { key: 'link', icon: 'link', label: 'الروابط', on: !!link, run: () => setTool('link') },
        ...(video
          ? []
          : [
              {
                key: 'timer',
                icon: 'timer-outline' as Icon,
                label: seconds ? `${seconds} ث` : 'العداد الزمني',
                on: !!seconds,
                run: () => setTool('timer'),
              },
            ]),
      ]
    : [];

  const quiet = tool === 'text' || tool === 'draw' || tool === 'cut' || tool === 'crop';
  const picture = { uri: shown ?? undefined };

  return (
    <View
      style={styles.root}
      onLayout={(e) => setRoot({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <View style={[styles.stage, stage]}>
        {video ? (
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
        ) : (
          <>
            {!cropped && captured.preview ? (
              <Image
                source={{ uri: captured.preview }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                fadeDuration={0}
              />
            ) : null}
            {shown && shown !== captured.preview ? (
              <Image
                source={picture}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                resizeMethod="resize"
                fadeDuration={0}
              />
            ) : null}
          </>
        )}
        {/* Everything in here is drawn onto the final photo / video. */}
        <View
          style={StyleSheet.absoluteFill}
          nativeID={OVERLAY}
          collapsable={false}
          pointerEvents={quiet ? 'none' : 'box-none'}
        >
          {CAN_EDIT ? <Strokes done={strokes} live={live} /> : null}
          {layers.map((l) =>
            tool === 'text' && l.id === editing ? null : (
              <LayerView
                key={l.id}
                layer={l}
                onChange={(n) => setLayers((all) => all.map((x) => (x.id === n.id ? n : x)))}
                onTap={() => {
                  if (l.type !== 'text') return;
                  setEditing(l.id);
                  setTool('text');
                }}
                onDrag={(y, done) => {
                  if (!done) return setDrag(y);
                  setDrag(null);
                  if (y !== null && y > binY) setLayers((all) => all.filter((x) => x.id !== l.id));
                }}
              />
            ),
          )}
        </View>
      </View>
      {sound ? <SoundLoop key={sound.uri + sound.startMs} sound={sound} paused={tool === 'sound'} /> : null}

      {!quiet && drag === null ? (
        <>
          <LinearGradient colors={['rgba(0,0,0,0.4)', 'transparent']} style={styles.shadeTop} pointerEvents="none" />
          <LinearGradient colors={['transparent', 'rgba(0,0,0,0.5)']} style={styles.shadeBottom} pointerEvents="none" />
          <SafeAreaView style={styles.safe} edges={['top', 'bottom']} pointerEvents="box-none">
            <View style={styles.center} pointerEvents="box-none">
              <ScrollView
                style={styles.sideBox}
                contentContainerStyle={styles.side}
                showsVerticalScrollIndicator={false}
                pointerEvents="box-none"
              >
                <Pressable style={styles.tool} onPress={onRetake} hitSlop={8} accessibilityLabel="إعادة التصوير">
                  <Ionicons name="close" size={30} color="#fff" />
                </Pressable>
                {canOnce && (
                  <View style={styles.toolRow}>
                    <Pressable
                      style={[styles.tool, once ? styles.toolOn : styles.toolOff]}
                      onPress={() => {
                        setHint(once ? 'عرض عادي' : 'مرة واحدة');
                        setOnce(!once);
                      }}
                      accessibilityRole="switch"
                      accessibilityLabel="مرة واحدة"
                      accessibilityState={{ checked: once }}
                    >
                      <Text style={styles.one}>1</Text>
                    </Pressable>
                    {labels ? <Text style={styles.label}>مرة واحدة</Text> : null}
                  </View>
                )}
                {tools.map((t) => (
                  <View key={t.key} style={styles.toolRow}>
                    <Pressable
                      style={[styles.tool, t.on ? styles.toolOn : styles.toolOff]}
                      onPress={t.run}
                      accessibilityRole="button"
                      accessibilityLabel={t.label}
                      accessibilityState={{ selected: !!t.on }}
                    >
                      <Ionicons name={t.icon} size={22} color="#fff" />
                    </Pressable>
                    {labels ? <Text style={styles.label}>{t.label}</Text> : null}
                  </View>
                ))}
              </ScrollView>
              <View style={styles.chips} pointerEvents="box-none">
                {sound ? (
                  <Pressable style={styles.chip} onPress={() => setTool('sound')}>
                    <Text style={styles.chipText} numberOfLines={1}>
                      🎵 {sound.title}
                    </Text>
                  </Pressable>
                ) : null}
                {link ? (
                  <Pressable style={styles.chip} onPress={() => setTool('link')}>
                    <Text style={styles.chipText} numberOfLines={1}>
                      🔗 {linkHost(link)}
                    </Text>
                  </Pressable>
                ) : null}
                {hint ? <Text style={[styles.chip, styles.chipText]}>{hint}</Text> : null}
              </View>
              {working ? <ActivityIndicator size="large" color="#fff" style={styles.wait} /> : null}
            </View>
            {footer(finish, working, once)}
          </SafeAreaView>
        </>
      ) : null}

      {drag !== null ? (
        <View style={styles.bin} pointerEvents="none">
          <View style={[styles.binIcon, inBin && { backgroundColor: colors.danger, transform: [{ scale: 1.25 }] }]}>
            <Ionicons name="trash" size={26} color="#fff" />
          </View>
        </View>
      ) : null}

      {tool === 'text' ? <TextTool key={editing ?? 'new'} value={textValue} onDone={textDone} /> : null}
      {tool === 'draw' ? (
        <DrawTool
          stage={stage}
          strokes={strokes}
          onLive={setLive}
          onStrokes={setStrokes}
          onDone={() => setTool('none')}
        />
      ) : null}
      {tool === 'cut' ? (
        <CutTool stage={stage} busy={working} onCut={(p) => void cut(p)} onClose={() => setTool('none')} />
      ) : null}
      {tool === 'crop' && base ? (
        <CropTool
          uri={base}
          onClose={() => setTool('none')}
          onDone={(r) => {
            // Text and drawings were placed on the old frame: keep them inside the new one.
            const k = Math.min(root.w / r.width, root.h / r.height);
            const w = r.width * k;
            const h = r.height * k;
            setLayers((all) => all.map((l) => ({ ...l, x: (l.x / stage.width) * w, y: (l.y / stage.height) * h })));
            setStrokes((all) =>
              all.map((s) => ({
                ...s,
                points: s.points.map((v, i) => (i % 2 ? (v / stage.height) * h : (v / stage.width) * w)),
              })),
            );
            setCropped(r);
            setTool('none');
          }}
        />
      ) : null}
      <StickerSheet
        visible={tool === 'stickers'}
        mine={store?.stickers ?? []}
        canCut={!video}
        onClose={() => setTool('none')}
        onCut={() => setTool('cut')}
        onEmoji={(text) => {
          place({ type: 'emoji', text });
          setTool('none');
        }}
        onText={(text) => {
          place({ type: 'text', text, color: '#FFFFFF', look: 'soft' });
          setTool('none');
        }}
        onMine={(s) => {
          const k = 170 / Math.max(s.width, s.height);
          place({ type: 'image', uri: s.uri, w: s.width * k, h: s.height * k });
          setTool('none');
        }}
        onDelete={(s) => void store?.removeSticker(s)}
      />
      <SoundSheet visible={tool === 'sound'} current={sound} onClose={() => setTool('none')} onPick={setSound} />
      <LinkSheet
        visible={tool === 'link'}
        value={link}
        onClose={() => setTool('none')}
        onDone={(l) => {
          setLink(l);
          setTool('none');
        }}
      />
      <TimerSheet
        visible={tool === 'timer'}
        value={seconds}
        onClose={() => setTool('none')}
        onDone={(s) => {
          setSeconds(s);
          setTool('none');
        }}
      />
      <ModeSheet
        visible={tool === 'mode'}
        speed={speed}
        muted={muted}
        onClose={() => setTool('none')}
        onSpeed={setSpeed}
        onMuted={setMuted}
      />
    </View>
  );
}

/** The chosen sound while editing, over and over from its start. */
function SoundLoop({ sound, paused }: { sound: EditSound; paused: boolean }) {
  const player = useAudioPlayer({ uri: sound.uri });
  const status = useAudioPlayerStatus(player);
  // Another screen («إرسال إلى») is open: quiet.
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const on = focused && !paused;
  useEffect(() => {
    if (!on) return player.pause();
    void prepareForListening()
      .then(() => player.seekTo(sound.startMs / 1000))
      .then(() => player.play())
      .catch(() => undefined);
  }, [on, player, sound.startMs]);
  useEffect(() => {
    if (!status.didJustFinish || !on) return;
    void player.seekTo(sound.startMs / 1000).then(() => player.play());
  }, [status.didJustFinish, on, player, sound.startMs]);
  return null;
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  // Left to right inside: positions are real pixels, not mirrored.
  stage: { position: 'absolute', overflow: 'hidden', direction: 'ltr' },
  safe: { flex: 1 },
  center: { flex: 1 },
  shadeTop: { position: 'absolute', top: 0, start: 0, end: 0, height: 140 },
  shadeBottom: { position: 'absolute', bottom: 0, start: 0, end: 0, height: 180 },
  sideBox: { position: 'absolute', top: 0, bottom: 0, start: 0 },
  side: { padding: spacing.sm, gap: 7, alignItems: 'flex-start' },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tool: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  toolOff: { backgroundColor: 'rgba(0,0,0,0.35)' },
  toolOn: { backgroundColor: colors.primary },
  label: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowRadius: 5,
  },
  one: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
    width: 24,
    height: 24,
    lineHeight: 20,
    borderRadius: 12,
    borderWidth: 1.8,
    borderColor: '#fff',
    textAlign: 'center',
  },
  chips: { position: 'absolute', top: spacing.md, start: 64, end: 64, alignItems: 'center', gap: 6 },
  chip: {
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: radius.lg,
    overflow: 'hidden',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    maxWidth: '100%',
  },
  chipText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  wait: { position: 'absolute', top: '45%', alignSelf: 'center' },
  bin: { position: 'absolute', bottom: 50, start: 0, end: 0, alignItems: 'center' },
  binIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
