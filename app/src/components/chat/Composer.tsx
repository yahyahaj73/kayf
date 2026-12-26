import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TextInputInstance,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Cut, useVoiceRecorder } from '@/chat/media/useVoiceRecorder';
import { Picked } from '@/chat/media/types';
import type { Sticker } from '@/chat/kinds';
import type { SavedSticker } from '@/sounds/store';
import { EmojiPanel } from '@/emoji/EmojiPanel';
import { EmojiText } from '@/emoji/EmojiText';
import { Draft, EMPTY, erase, insert, retype } from '@/emoji/entities';
import { alignRight, colors, radius, spacing } from '@/theme';
import { HoldBar, LockedPanel, LockPill } from './VoiceRecordingBar';

type Mode = 'voice' | 'video';
type Phase = 'none' | 'pressing' | 'holding' | 'locked';

const HOLD_MS = 250;
const CANCEL_DX = 120;
const LOCK_DY = -90;

/**
 * The input bar: one round button on the right, the text with 🙂, 📎, 📷 — send when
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
  onSticker,
  onMySticker,
  editing,
}: {
  onText: (d: Draft) => void;
  onTyping: () => void;
  onAttach: () => void;
  /** A finished voice message: send it (once = view once). */
  onVoice: (p: Picked, once: boolean) => void;
  onVideoNote: () => void;
  /** 📷 the in-app camera (Android; hidden on the web). */
  onCamera?: () => void;
  onSticker: (s: Sticker) => void;
  onMySticker: (s: SavedSticker) => void;
  /** «تعديل»: the words being changed (the button saves instead of sending). */
  editing?: ({ id: string } & Draft) | null;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const { text } = draft;
  const [stickers, setStickers] = useState(false);
  const input = useRef<TextInputInstance>(null);
  // What was being written before «تعديل» comes back after it.
  const kept = useRef<Draft>(EMPTY);
  // Where the panel puts an emoji: the place of the cursor.
  const cursor = useRef(0);
  const editId = editing?.id ?? null;
  useEffect(() => {
    if (!editId) return;
    kept.current = EMPTY;
    setDraft((d) => {
      kept.current = d;
      return { text: editing!.text, emojis: editing!.emojis };
    });
    cursor.current = editing!.text.length;
    setStickers(false);
    input.current?.focus();
    return () => {
      setDraft(kept.current);
      cursor.current = kept.current.text.length;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);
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
    onText(draft);
    if (editId) return;
    setDraft(EMPTY);
    cursor.current = 0;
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
      {/* The input can only show plain emoji: this is how it will look. */}
      {draft.emojis.length && !holding ? (
        <View style={styles.look} accessibilityLabel="شكل الرسالة">
          <EmojiText text={text} emojis={draft.emojis} style={styles.lookText} />
        </View>
      ) : null}
      {hasText ? (
        <Pressable onPress={send} style={styles.round} accessibilityLabel={editId ? 'حفظ التعديل' : 'إرسال'}>
          {editId ? (
            <Ionicons name="checkmark" size={26} color="#fff" />
          ) : (
            <Ionicons name="send" size={22} color="#fff" style={{ transform: [{ scaleX: -1 }] }} />
          )}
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
      {holding ? (
        <HoldBar durationMs={voice.durationMs} slide={drag.dx} />
      ) : (
        <>
          <View style={styles.field}>
            <TextInput
              ref={input}
              onFocus={() => setStickers(false)}
              value={text}
              onSelectionChange={(e) => {
                cursor.current = e.nativeEvent.selection.end;
              }}
              onChangeText={(t) => {
                // Written with the keyboard: the cursor's own event comes after it.
                cursor.current = Math.max(0, cursor.current + t.length - text.length);
                setDraft((d) => retype(d, t));
                if (t) onTyping();
              }}
              placeholder="رسالة"
              placeholderTextColor={colors.textFaint}
              style={styles.input}
              multiline
              maxLength={4000}
            />
            {
              <Pressable
                onPress={() => {
                  if (!stickers) Keyboard.dismiss();
                  else input.current?.focus();
                  setStickers(!stickers);
                }}
                hitSlop={8}
                style={styles.smile}
                accessibilityRole="button"
                accessibilityLabel={stickers ? 'لوحة المفاتيح' : 'إيموجي وملصقات'}
              >
                <Ionicons name={stickers ? 'keypad-outline' : 'happy-outline'} size={24} color={colors.textMuted} />
              </Pressable>
            }
          </View>
          {editId ? null : (
            <Pressable onPress={onAttach} hitSlop={8} style={styles.icon} accessibilityLabel="إرفاق">
              <Ionicons name="attach" size={26} color={colors.textMuted} style={{ transform: [{ rotate: '45deg' }] }} />
            </Pressable>
          )}
          {onCamera && !hasText && !editId && (
            <Pressable onPress={onCamera} hitSlop={8} style={styles.icon} accessibilityLabel="الكاميرا">
              <Ionicons name="camera-outline" size={25} color={colors.textMuted} />
            </Pressable>
          )}
        </>
      )}
      {holding && <LockPill lift={drag.dy} />}
      {stickers && !holding ? (
        <EmojiPanel
          onEmoji={(plain, ref) => {
            const at = cursor.current;
            cursor.current = at + plain.length;
            setDraft((d) => insert(d, at, plain, ref));
            onTyping();
          }}
          onErase={() => {
            const r = erase(draft, cursor.current);
            cursor.current = r.at;
            setDraft(r.draft);
          }}
          onSticker={editId ? undefined : onSticker}
          onMySticker={onMySticker}
        />
      ) : null}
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
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
  },
  look: {
    width: '100%',
    maxHeight: 96,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  lookText: { color: colors.text, fontSize: 16, lineHeight: 26, textAlign: alignRight },
  smile: { height: 46, justifyContent: 'center', paddingHorizontal: 10 },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 140,
    color: colors.text,
    fontSize: 16,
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
