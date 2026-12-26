import AsyncStorage from '@react-native-async-storage/async-storage';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KayfMedia } from '@modules/kayf-media';
import { KayfScreen } from '@modules/kayf-screen';
import type { Captured } from '@/camera/captured';
import {
  cameraPrefs,
  CameraPrefs,
  keepCameraPrefs,
  nextCountdown,
  STABILIZER_LABEL,
  VIDEO_LABEL,
  videoSetup,
} from '@/camera/prefs';
import { shootPhoto, shootVideo } from '@/camera/shoot';
import { useExposure } from '@/camera/useExposure';
import { useZoom, zoomLabel } from '@/camera/useZoom';
import { MAX_FILE_TEXT } from '@/chat/media/types';
import type { EditSound } from '@/editor/types';
import { notice } from '@/lib/confirm';
import { useIsOwner } from '@/security/useNoShare';
import { SoundSheet } from '@/sounds/SoundSheet';
import { setNextSound } from '@/sounds/store';
import { colors, radius, spacing } from '@/theme';
import { CameraStrip, StripTool } from './CameraStrip';
import { ExposureDial } from './ExposureDial';
import { RingLight, RingLightPanel, useRingLight } from './RingLight';
import { Shutter, shutterStyle } from './Shutter';
import { ZoomRuler } from './ZoomRuler';

/** Sliding up this far while holding the shutter zooms all the way in. */
const ZOOM_SLIDE = 280;
/** «لقطات متعددة»: at most this many photos at once. */
const MAX_SHOTS = 10;

/** «قوي» = the phone's strongest, part of the video from its start. */
const STEADY = { off: 'off', normal: 'standard', strong: 'cinematic' } as const;

const distance = (t: readonly { pageX: number; pageY: number }[]) =>
  Math.hypot(t[0]!.pageX - t[1]!.pageX, t[0]!.pageY - t[1]!.pageY);

/**
 * The app's own camera, filling the whole screen like Snapchat: tap = photo,
 * hold = video, tools down the right side. On the picture: tap = focus and
 * brightness (drag up / down, 🔒), two taps = flip, two fingers = zoom. Used by
 * the camera tab, the 📷 button in a chat and the story camera. CAMERA is asked
 * when the screen is used (`autoAsk`) or by its button; RECORD_AUDIO at the
 * first video. `active` false releases the camera (another tab is open) once a
 * photo being taken is saved: keep this mounted under the preview until then.
 */
export function CameraCapture({
  active = true,
  autoAsk = true,
  onCaptured,
  onMany,
  topStart,
  topEnd,
  bottomEnd,
  bottomInset,
  modes = false,
}: {
  active?: boolean;
  autoAsk?: boolean;
  onCaptured: (c: Captured) => void;
  /** «لقطات متعددة» (missing: the switch isn't offered). */
  onMany?: (shots: Captured[]) => void;
  topStart?: ReactNode;
  topEnd?: ReactNode;
  /** Bottom row, left of the shutter (e.g. «ذكرياتي»). */
  bottomEnd?: ReactNode;
  /** Height covered at the bottom (the floating tab bar); default: the phone's own bar. */
  bottomInset?: number;
  /** Telegram-style «مقطع مرئي · صورة» switch: tap records in video mode. */
  modes?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const owner = useIsOwner();
  const camera = useRef<CameraView>(null);
  const [cam, askCam] = useCameraPermissions();
  const [mic, askMic] = useMicrophonePermissions();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [facing, setFacing] = useState<'front' | 'back'>('back');
  const front = facing === 'front';
  const [flash, setFlash] = useState<'off' | 'on'>('off');
  // CameraX binds either photo or video, so holding switches to video first.
  const [mode, setMode] = useState<'picture' | 'video'>('picture');
  const wantVideo = useRef(false);
  const [recording, setRecording] = useState(false);
  const filmingSince = useRef(0);
  /** Digital zoom while filming: ms, factor, ms, factor… */
  const steps = useRef<number[]>([]);
  const [locked, setLocked] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Taking a photo: the camera stays on until the full-size file is saved. */
  const [shooting, setShooting] = useState(false);
  const [baking, setBaking] = useState(false);

  const zoom = useZoom(front);
  const light = useExposure(front, zoom.info);
  const startZoom = useRef(1);

  const [prefs, setPrefs] = useState<CameraPrefs>(cameraPrefs);
  const change = (p: Partial<CameraPrefs>) =>
    setPrefs((old) => {
      const next = { ...old, ...p };
      keepCameraPrefs(next);
      return next;
    });
  const filmModes = zoom.info.videoModes ?? [];
  const video = videoSetup(prefs.video, filmModes, !!zoom.info.hevc);
  /** What the phone really did while filming, and where its stabiliser refused. */
  const [did, setDid] = useState('');
  const [filmed, setFilmed] = useState<{ width: number; height: number; codec: string; fps: number; mbps: number }>();
  const [unsteady, setUnsteady] = useState('');
  const steadyKey = `${facing}-${video.mode}-${prefs.stabilizer}`;
  const [many, setMany] = useState(false);
  const [shots, setShots] = useState<Captured[]>([]);
  const [sound, setSound] = useState<EditSound | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [left, setLeft] = useState(0); // the countdown on the screen
  const countdown = useRef<ReturnType<typeof setInterval> | null>(null);

  const ring = front && flash === 'on';
  const ringLight = useRingLight(ring && active && !!cam?.granted);
  const [tuning, setTuning] = useState(false);
  const hint = useHint();
  const [pick, setPick] = useState<'photo' | 'video'>('photo');
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const restMode = () => (modes && pickRef.current === 'video' ? 'video' : 'picture');

  function choose(next: 'photo' | 'video') {
    if (recording || busy || next === pick) return;
    setPick(next);
    setMode(next === 'video' ? 'video' : 'picture');
    setError('');
  }

  // The camera is open (first time, flipped, photo ↔ video): put everything back.
  const onReady = () => {
    zoom.again();
    light.again();
    KayfScreen?.stabilize?.(front, prefs.stabilizer);
    if (wantVideo.current) void record();
  };

  function zoomTo(z: number) {
    zoom.zoomTo(z);
    if (filmingSince.current) steps.current.push(Date.now() - filmingSince.current, zoom.digitalNow());
  }

  function flip() {
    if (recording || busy) return;
    light.auto();
    zoom.zoomTo(1);
    setFacing(front ? 'back' : 'front');
    setTuning(false);
  }

  // ---- the picture: one finger = focus, two fingers = zoom, two quick taps = flip
  const touch = useRef({ x: 0, y: 0, pinch: 0, moved: false, light: false });
  const lastTap = useRef(0);

  function pictureStart(e: GestureResponderEvent) {
    touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, pinch: 0, moved: false, light: false };
  }

  function pictureMove(e: GestureResponderEvent) {
    const t = e.nativeEvent.touches;
    const s = touch.current;
    if (t.length >= 2) {
      s.moved = true;
      s.light = false;
      const d = distance(t);
      if (!s.pinch) {
        s.pinch = d;
        startZoom.current = zoom.now.current;
      } else zoomTo((startZoom.current * d) / s.pinch);
      return;
    }
    // The dial is open: up = brighter, down = darker.
    const up = s.y - e.nativeEvent.pageY;
    if (s.pinch || !light.spot || (!s.light && Math.abs(up) < 8)) return;
    if (!s.light) {
      s.light = true;
      s.moved = true;
      light.dragStart();
    }
    light.drag(up);
  }

  function pictureEnd() {
    const s = touch.current;
    if (s.moved) return;
    if (tuning) return setTuning(false);
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      return flip();
    }
    lastTap.current = now;
    light.touch(s.x, s.y, zoom.digital, size.w / 2, size.h / 2);
  }

  useEffect(() => {
    if (autoAsk && cam && !cam.granted && cam.canAskAgain) void askCam();
  }, [autoAsk, cam, askCam]);

  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(t);
  }, [recording]);

  const stopCountdown = () => {
    if (countdown.current) clearInterval(countdown.current);
    countdown.current = null;
    setLeft(0);
  };
  // Another screen is open: no shot behind it.
  useEffect(() => {
    if (!active) stopCountdown();
    return stopCountdown;
  }, [active]);

  /** «العدّاد»: 3 · 2 · 1, then `run`. A tap meanwhile cancels. */
  function afterCountdown(run: () => void) {
    if (countdown.current) return stopCountdown();
    if (!prefs.countdown) return run();
    let n: number = prefs.countdown;
    setLeft(n);
    countdown.current = setInterval(() => {
      n -= 1;
      if (n > 0) return setLeft(n);
      stopCountdown();
      run();
    }, 1000);
  }

  // ------------------------------------------------------------ taking them

  async function photo() {
    if (!camera.current || busy || mode !== 'picture') return;
    if (many && shots.length >= MAX_SHOTS) return setError(`وصلت ${MAX_SHOTS} لقطات، اضغط «تم»`);
    setBusy(true);
    setShooting(true);
    setError('');
    const shot = await shootPhoto(camera.current, {
      digital: zoom.digitalNow(),
      many,
      saved: () => {
        setShooting(false);
        setBusy(false);
      },
    });
    if (!shot) return setError('تعذّر التقاط الصورة، حاول مرة ثانية');
    if (many) return setShots((all) => [...all, shot]);
    done(shot);
  }

  function done(shot: Captured) {
    if (sound) setNextSound(sound);
    if (!light.locked) light.auto(); // a lock stays for the next shot
    onCaptured(shot);
    zoom.zoomTo(1);
  }

  async function canRecord() {
    if (mic?.granted) return true;
    const r = await askMic();
    if (!r.granted) setError('اسمح لـ«كيف» باستخدام المايكروفون لتصوير فيديو');
    return r.granted;
  }

  /** Video mode: tap to start, tap again to stop. */
  async function toggleRecord() {
    if (recording) return camera.current?.stopRecording();
    if (busy || !(await canRecord())) return;
    afterCountdown(() => {
      wantVideo.current = true;
      void record();
    });
  }

  async function holdStart() {
    if (busy || baking) return;
    if (many) return setError('اللقطات المتعددة للصور بس');
    if (!mic?.granted) return void canRecord(); // the finger is usually up by now; hold again
    wantVideo.current = true;
    if (mode === 'video') return void record();
    setMode('video');
    // onCameraReady starts it; this is a fallback if the event doesn't come.
    setTimeout(() => wantVideo.current && void record(), 900);
  }

  function holdEnd() {
    if (recording) camera.current?.stopRecording();
    else if (wantVideo.current) {
      wantVideo.current = false;
      setMode('picture');
    }
  }

  async function record() {
    if (!camera.current || !wantVideo.current) return;
    wantVideo.current = false;
    setSeconds(0);
    setRecording(true);
    filmingSince.current = Date.now();
    steps.current = [0, zoom.digitalNow()];
    // A second later the camera has settled: did the stabiliser really start?
    const look = setTimeout(async () => {
      const state = (await KayfScreen?.cameraState?.().catch(() => '')) ?? '';
      setDid(state);
      if (!state || prefs.stabilizer === 'off') return;
      const on = prefs.stabilizer === 'strong' ? /stab=2/.test(state) : /stab=[12]|ois=1/.test(state);
      setUnsteady(on ? '' : steadyKey);
    }, 1200);
    try {
      const shot = await shootVideo(camera.current, () => steps.current, {
        baking: () => {
          setRecording(false);
          setBaking(true);
        },
        tooBig: () => setError(`الفيديو أكبر من ${MAX_FILE_TEXT}`),
      });
      if (shot) {
        if (owner && shot.preview) void KayfMedia?.videoInfo?.(shot.preview).then(setFilmed, () => undefined);
        done(shot);
      }
    } catch {
      setError('تعذّر تصوير الفيديو، حاول مرة ثانية');
    } finally {
      clearTimeout(look);
      filmingSince.current = 0;
      setBaking(false);
      setRecording(false);
      setLocked(false);
      setMode(restMode());
    }
  }

  // ------------------------------------------------------------ the tools on the side

  const main: StripTool[] = [
    { key: 'flip', icon: 'camera-reverse', label: 'تبديل الكاميرا', onPress: flip },
    {
      key: 'flash',
      icon: flash === 'on' ? 'flash' : 'flash-off',
      label: 'الفلاش',
      onPress: () => setFlash(flash === 'on' ? 'off' : 'on'),
    },
    ...(ring
      ? [
          {
            key: 'tune',
            icon: 'options' as const,
            label: 'تعديل الإضاءة',
            on: tuning,
            onPress: () => setTuning((v) => !v),
          },
        ]
      : []),
    // Video quality: what will really be filmed; a tap goes to the next one this phone has.
    ...(filmModes.length
      ? [
          {
            key: 'quality',
            text: VIDEO_LABEL[video.mode],
            label: `دقة الفيديو · ${VIDEO_LABEL[video.mode]}`,
            onPress: () => change({ video: filmModes[(filmModes.indexOf(video.mode) + 1) % filmModes.length]! }),
          },
        ]
      : []),
    // Baked in by our own media module.
    ...(KayfMedia
      ? [
          {
            key: 'sound',
            icon: 'musical-notes' as const,
            label: 'الأصوات',
            on: !!sound,
            onPress: () => setChoosing(true),
          },
        ]
      : []),
  ];
  const steady = zoom.info.stabilizers;
  const more: StripTool[] = [
    {
      key: 'countdown',
      icon: 'timer-outline',
      label: prefs.countdown ? `العدّاد · ${prefs.countdown} ث` : 'العدّاد',
      on: prefs.countdown > 0,
      onPress: () => change({ countdown: nextCountdown(prefs.countdown) }),
    },
    {
      key: 'grid',
      icon: 'grid-outline',
      label: 'مربعات',
      on: prefs.grid,
      onPress: () => change({ grid: !prefs.grid }),
    },
    ...(onMany && !(modes && pick === 'video')
      ? [
          {
            key: 'many',
            icon: 'copy-outline' as const,
            label: 'لقطات متعددة',
            on: many,
            onPress: () => {
              setMany(!many);
              setShots([]);
              setError('');
            },
          },
        ]
      : []),
    ...(steady.length
      ? [
          {
            key: 'steady',
            icon: 'videocam-outline' as const,
            label: `تثبيت الفيديو · ${STABILIZER_LABEL[prefs.stabilizer]}${
              unsteady === steadyKey ? ` (مو متاح مع ${VIDEO_LABEL[video.mode]})` : ''
            }`,
            on: prefs.stabilizer === 'strong',
            onPress: () => {
              const all = ['off', ...steady] as const;
              const stabilizer = all[(all.indexOf(prefs.stabilizer) + 1) % all.length]!;
              change({ stabilizer });
              KayfScreen?.stabilize?.(front, stabilizer);
            },
          },
        ]
      : []),
  ];

  const ruler =
    cam?.granted && zoom.max > 1.05 ? (
      <ZoomRuler
        min={zoom.min}
        max={zoom.max}
        zoom={zoom.zoom}
        onZoom={zoomTo}
        onDetails={
          owner
            ? () =>
                notice(
                  'كاميرا هذا الجوال',
                  `${zoom.info.model}\nيعطي التطبيقات: ${zoomLabel(zoom.info.minZoom)} – ${zoomLabel(zoom.info.maxZoom)}\nنوصل إلى: ${zoomLabel(zoom.max)}\nالعدسات: ${zoom.info.lenses}\nالفيديو: ${filmModes.map((m) => VIDEO_LABEL[m]).join(' · ') || '—'}${zoom.info.hevc ? ' · H.265' : ''}\n8K للتطبيقات: ${zoom.info.eightK ? 'نعم' : 'لا'}${
                    filmed
                      ? `\nآخر فيديو: ${filmed.width}×${filmed.height} · ${Math.round(filmed.fps)} إطار · ${filmed.codec.includes('hevc') ? 'H.265' : 'H.264'} · ${Math.round(filmed.mbps)} ميجابت\n${did}`
                      : ''
                  }`,
                )
            : undefined
        }
      />
    ) : null;

  const enabled = !!cam?.granted && active && !baking;
  const words = recording
    ? `● ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}${
        modes ? '' : locked ? '  ·  🔒 اضغط للإيقاف' : '  ·  اسحب لـ🔒'
      }`
    : baking
      ? 'جاري تجهيز الفيديو…'
      : error || (modes ? '' : many ? 'صوّر لين 10 لقطات' : hint ? 'اضغط للصورة، مطوّلاً للفيديو' : '');

  return (
    <View
      style={styles.root}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {cam?.granted && (active || shooting) ? (
        <CameraView
          ref={camera}
          // Past the camera's own zoom: the preview itself is enlarged.
          style={[StyleSheet.absoluteFill, { transform: [{ scale: zoom.digital }] }]}
          facing={facing}
          mode={mode}
          flash={ring ? 'off' : flash}
          // The light is on only while something is taken, never when the camera opens.
          enableTorch={recording && flash === 'on' && !ring}
          // A selfie is saved as it was on the screen.
          mirror={front}
          zoom={zoom.share}
          animateShutter={false}
          mute={false}
          videoQuality={video.quality}
          videoBitrate={video.bitrate}
          videoStabilizationMode={STEADY[prefs.stabilizer]}
          // Ours (scripts/patch-camera.js): not in expo-camera's own types.
          {...{ videoFrameRate: video.fps, videoCodec: video.codec }}
          onCameraReady={onReady}
        />
      ) : (
        <View style={styles.center}>
          {cam && !cam.granted && (
            <>
              <Ionicons name="camera" size={56} color={colors.primaryLight} />
              <Text style={styles.msg}>
                {cam.canAskAgain ? 'الكاميرا تحتاج إذنك' : 'الكاميرا مقفلة لـ«كيف» من إعدادات الجوال'}
              </Text>
              {cam.canAskAgain && (
                <Pressable style={styles.allow} onPress={() => void askCam()}>
                  <Text style={styles.allowText}>السماح بالكاميرا</Text>
                </Pressable>
              )}
            </>
          )}
        </View>
      )}
      {prefs.grid && cam?.granted ? <Grid /> : null}
      {ring && <RingLight light={ringLight.value} />}
      {cam?.granted ? (
        <View
          style={StyleSheet.absoluteFill}
          onStartShouldSetResponder={() => true}
          onResponderGrant={pictureStart}
          onResponderMove={pictureMove}
          onResponderRelease={pictureEnd}
          accessible
          accessibilityLabel="المس للتركيز، نقرتين لقلب الكاميرا، وإصبعين للزوم"
        />
      ) : null}
      <ExposureDial e={light} width={size.w} />
      {left > 0 ? (
        <View style={styles.count} pointerEvents="none">
          <Text style={styles.countText}>{left}</Text>
        </View>
      ) : null}

      <SafeAreaView style={styles.overlay} edges={['top']} pointerEvents="box-none">
        <View style={{ flex: 1 }} pointerEvents="box-none">
          {recording ? null : (
            <>
              <CameraStrip
                top={topStart}
                main={main}
                more={more}
                panel={ring && tuning ? <RingLightPanel light={ringLight.value} onChange={ringLight.set} /> : null}
              />
              <View style={styles.topEnd} pointerEvents="box-none">
                {topEnd}
                {sound ? (
                  <Pressable style={styles.sound} onPress={() => setSound(null)} accessibilityLabel="إزالة الصوت">
                    <Text style={styles.soundText} numberOfLines={1}>
                      🎵 {sound.title}
                    </Text>
                    <Ionicons name="close" size={16} color="#fff" />
                  </Pressable>
                ) : null}
              </View>
            </>
          )}
        </View>
        {words ? <Text style={styles.timer}>{words}</Text> : null}
        {modes && !recording && (
          <View style={styles.modes}>
            {(
              [
                ['video', 'مقطع مرئي'],
                ['photo', 'صورة'],
              ] as const
            ).map(([k, label]) => (
              <Pressable key={k} onPress={() => choose(k)} hitSlop={8} accessibilityLabel={label}>
                <Text style={[styles.modeText, pick === k && styles.modeOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {ruler}
        <View style={[styles.controls, { paddingBottom: spacing.lg + (bottomInset ?? insets.bottom) }]}>
          <View style={styles.side}>
            {many && shots.length ? (
              <Pressable
                style={styles.done}
                onPress={() => {
                  const all = shots;
                  setShots([]);
                  setMany(false);
                  if (!light.locked) light.auto();
                  onMany?.(all);
                }}
                accessibilityLabel={`تم، ${shots.length} لقطات`}
              >
                <Image source={{ uri: shots[shots.length - 1]!.preview }} style={styles.thumb} />
                <Text style={styles.doneText}>تم ({shots.length})</Text>
              </Pressable>
            ) : null}
          </View>
          {modes && pick === 'video' ? (
            <Pressable
              onPress={() => void toggleRecord()}
              disabled={!enabled}
              style={[shutterStyle.ring, styles.shutterVideo, recording && shutterStyle.on]}
              accessibilityLabel={recording ? 'إيقاف التسجيل' : 'بدء التسجيل'}
            />
          ) : (
            <Shutter
              enabled={enabled}
              recording={recording}
              locked={locked}
              onTap={() => afterCountdown(() => void photo())}
              onHold={() => void holdStart()}
              onHoldEnd={holdEnd}
              onLock={() => setLocked(true)}
              onSlide={(up) => {
                if (up === null) startZoom.current = Math.max(1, zoom.now.current);
                else if (up) zoomTo(startZoom.current * Math.pow(zoom.max, up / ZOOM_SLIDE));
              }}
            />
          )}
          <View style={styles.side}>{recording ? null : bottomEnd}</View>
        </View>
      </SafeAreaView>
      <SoundSheet visible={choosing} current={sound} onClose={() => setChoosing(false)} onPick={setSound} />
    </View>
  );
}

/** «اضغط للصورة…» is for the first few times only. */
const HINT_KEY = 'kayf.camera.hint';
const HINT_TIMES = 4;
let hinted: Promise<boolean> | null = null;
function useHint() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    // Once per launch, whichever camera screen is first.
    hinted ??= AsyncStorage.getItem(HINT_KEY)
      .then((v) => {
        const n = Number(v) || 0;
        if (n < HINT_TIMES) void AsyncStorage.setItem(HINT_KEY, String(n + 1)).catch(() => undefined);
        return n < HINT_TIMES;
      })
      .catch(() => false);
    let live = true;
    void hinted.then((v) => live && setShow(v));
    return () => {
      live = false;
    };
  }, []);
  return show;
}

/** «مربعات»: thirds, to keep the photo straight. Never on the photo itself. */
function Grid() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {(['33.33%', '66.66%'] as const).map((p) => (
        <View key={`v${p}`} style={[styles.gridLine, { left: p, top: 0, bottom: 0, width: 1 }]} />
      ))}
      {(['33.33%', '66.66%'] as const).map((p) => (
        <View key={`h${p}`} style={[styles.gridLine, { top: p, left: 0, right: 0, height: 1 }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  msg: { color: '#fff', fontSize: 15, textAlign: 'center', paddingHorizontal: spacing.xl },
  allow: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
  },
  allowText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  topEnd: { position: 'absolute', top: 8, end: 12, alignItems: 'flex-end', gap: 8 },
  sound: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 200,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  soundText: { color: '#fff', fontSize: 13, fontWeight: '700', flexShrink: 1 },
  timer: {
    color: '#fff',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: spacing.sm,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowRadius: 4,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  side: { width: 92, alignItems: 'center' },
  shutterVideo: { backgroundColor: 'rgba(239,68,68,0.55)' },
  modes: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xl, marginBottom: spacing.md },
  modeText: { color: 'rgba(255,255,255,0.65)', fontSize: 15, fontWeight: '600' },
  modeOn: { color: '#fff', fontWeight: '800' },
  done: { alignItems: 'center', gap: 4 },
  thumb: { width: 46, height: 58, borderRadius: 10, borderWidth: 2, borderColor: '#fff' },
  doneText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  count: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  countText: {
    color: '#fff',
    fontSize: 130,
    fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowRadius: 14,
  },
  gridLine: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.35)' },
});
