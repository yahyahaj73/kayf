import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Cut, useVoiceRecorder } from '@/chat/media/useVoiceRecorder';
import { Picked } from '@/chat/media/types';
import { colors, radius, spacing } from '@/theme';
import { HoldBar, LockedPanel, LockPill } from './VoiceRecordingBar';

type Mode = 'voice' | 'video';
type Phase = 'none' | 'pressing' | 'holding' | 'locked';

const HOLD_MS = 250;
const CANCEL_DX = 120;
const LOCK_DY = -90;

/**
 * The input bar, like WhatsApp: text, 📎, 📷 and one round button — send when
 * there is text; otherwise tap to switch 🎤 / 📹 and hold to record.
 * Voice: release = send · slide sideways = cancel · slide up = lock (hands-free,
 * with pause, delete and the view-once «1»). Under 1 s is not sent.
 */
export function Composer({
  onText,
  onTyping,
  onAttach,
  onVoice,
  onVideoNote,
  onCamera,
}: {
  onText: (text: string) => void;
  onTyping: () => void;
  onAttach: () => void;
  /** A finished voice message: send it (once = view once). */
  onVoice: (p: Picked, once: boolean) => void;
  onVideoNote: () => void;
  /** 📷 the in-app camera (Android; hidden on the web). */
  onCamera?: () => void;
}) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<Mode>('voice');
  const voice = useVoiceRecorder();
  const [phase, setPhaseRaw] = useState<Phase>('none');
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const [once, setOnce] = useState(false);
  const [cut, setCut] = useState<Cut | null>(null);
  const [hint, setHint] = useState('');

  const cutRef = useRef<Cut | null>(null);
  cutRef.current = cut;

  const phaseRef = useRef<Phase>('none');
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseRaw(p);
  };
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const starting = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(''), 2200);
    return () => clearTimeout(t);
  }, [hint]);

  const hasText = text.trim().length > 0;

  function send() {
    onText(text);
    setText('');
  }

  // The gesture handlers are made once; they call the latest versions through this ref.
  const latest = useRef({ mode, voice, onVoice, onVideoNote });
  latest.current = { mode, voice, onVoice, onVideoNote };

  async function finish(cancel: boolean, asOnce = false) {
    await starting.current;
    const p = await latest.current.voice.stop(cancel, cutRef.current ?? undefined);
    setCut(null);
    setPhase('none');
    setDrag({ dx: 0, dy: 0 });
    setOnce(false);
    if (p) latest.current.onVoice(p, asOnce);
    else if (!cancel) setHint('اضغط مطوّلاً للتسجيل');
  }

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          setPhase('pressing');
          holdTimer.current = setTimeout(() => {
            if (phaseRef.current !== 'pressing') return;
            if (latest.current.mode === 'video') {
              setPhase('none');
              latest.current.onVideoNote();
              return;
            }
            setPhase('holding');
            starting.current = latest.current.voice.start().then((ok) => {
              if (!ok) setPhase('none');
              return ok;
            });
          }, HOLD_MS);
        },
        onPanResponderMove: (_, g) => {
          if (phaseRef.current !== 'holding') return;
          setDrag({ dx: g.dx, dy: g.dy });
          if (Math.abs(g.dx) > CANCEL_DX) void finish(true);
          else if (g.dy < LOCK_DY) {
            setPhase('locked');
            setDrag({ dx: 0, dy: 0 });
          }
        },
        onPanResponderRelease: () => {
          if (holdTimer.current) clearTimeout(holdTimer.current);
          const p = phaseRef.current;
          if (p === 'pressing') {
            setPhase('none');
            setMode((m) => (m === 'voice' ? 'video' : 'voice'));
            setHint(latest.current.mode === 'voice' ? 'اضغط مطوّلاً لتصوير رسالة فيديو' : 'اضغط مطوّلاً للتسجيل');
          } else if (p === 'holding') void finish(false);
        },
        onPanResponderTerminate: () => {
          if (holdTimer.current) clearTimeout(holdTimer.current);
          if (phaseRef.current === 'holding') void finish(true);
          else if (phaseRef.current === 'pressing') setPhase('none');
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  if (phase === 'locked') {
    return (
      <View style={styles.bar}>
        <LockedPanel
          state={voice.state}
          durationMs={voice.durationMs}
          levels={voice.levels}
          take={voice.take}
          cut={cut}
          onCut={setCut}
          once={once}
          onToggleOnce={() => setOnce((o) => !o)}
          onDelete={() => void finish(true)}
          onPauseResume={() => {
            setCut(null);
            void (voice.state === 'paused' ? voice.resume() : voice.pause());
          }}
          onSend={() => void finish(false, once)}
        />
      </View>
    );
  }

  const holding = phase === 'holding' && voice.recording;

  return (
    <View style={styles.bar}>
      {holding ? (
        <HoldBar durationMs={voice.durationMs} slide={drag.dx} />
      ) : (
        <>
          <TextInput
            value={text}
            onChangeText={(t) => {
              setText(t);
              if (t) onTyping();
            }}
            placeholder="رسالة"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
            multiline
            maxLength={4000}
          />
          <Pressable onPress={onAttach} hitSlop={8} style={styles.icon} accessibilityLabel="إرفاق">
            <Ionicons name="attach" size={26} color={colors.textMuted} style={{ transform: [{ rotate: '45deg' }] }} />
          </Pressable>
          {onCamera && !hasText && (
            <Pressable onPress={onCamera} hitSlop={8} style={styles.icon} accessibilityLabel="الكاميرا">
              <Ionicons name="camera-outline" size={25} color={colors.textMuted} />
            </Pressable>
          )}
        </>
      )}
      {hasText ? (
        <Pressable onPress={send} style={styles.round} accessibilityLabel="إرسال">
          <Ionicons name="send" size={22} color="#fff" style={{ transform: [{ scaleX: -1 }] }} />
        </Pressable>
      ) : (
        <View
          {...pan.panHandlers}
          style={[styles.round, holding && styles.roundRec]}
          accessible
          accessibilityRole="button"
          accessibilityLabel={mode === 'voice' ? 'رسالة صوتية: اضغط مطولاً للتسجيل' : 'رسالة فيديو: اضغط مطولاً للتصوير'}
        >
          <Ionicons name={mode === 'voice' ? 'mic' : 'videocam'} size={holding ? 28 : 22} color="#fff" />
        </View>
      )}
      {holding && <LockPill lift={drag.dy} />}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {voice.denied && (
        <Text style={styles.denied}>
          {Platform.OS === 'web'
            ? 'اسمح للمتصفح باستخدام المايكروفون'
            : 'اسمح لـ«كيف» باستخدام المايكروفون من الإعدادات'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexWrap: 'wrap',
  },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 140,
    color: colors.text,
    fontSize: 16,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    textAlign: 'right',
  },
  icon: { height: 46, justifyContent: 'center', paddingHorizontal: 2 },
  round: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundRec: { backgroundColor: colors.danger, transform: [{ scale: 1.45 }] },
  hint: { width: '100%', color: colors.textMuted, fontSize: 12, textAlign: 'center' },
  denied: { width: '100%', color: colors.warning, fontSize: 12, textAlign: 'center' },
});
