import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { LibrarySound, soundsApi } from '@/api/endpoints';
import { useSounds } from '@/chat/ChatProvider';
import { prepareForListening } from '@/chat/media/playback';
import type { EditSound } from '@/editor/types';
import { alignRight, colors, radius, spacing } from '@/theme';
import type { SavedSound } from './store';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
type Row = { key: string; title: string; seconds: number; id?: string; uri?: string; fav?: SavedSound };

/** An audio file from the phone (the system's file picker: no permission). */
export async function pickAudioFile(): Promise<{ uri: string; title: string } | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: false });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  const title = (a.name ?? '')
    .replace(/\.[a-z0-9]{2,4}$/i, '')
    .trim()
    .slice(0, 60);
  return { uri: a.uri, title: title || 'صوت من جوالي' };
}

/** «الأصوات»: مفضلتي · المكتبة · من الجوال. */
export function SoundSheet({
  visible,
  current,
  onClose,
  onPick,
}: {
  visible: boolean;
  current: EditSound | null;
  onClose: () => void;
  onPick: (s: EditSound | null) => void;
}) {
  const store = useSounds();
  const [tab, setTab] = useState<'fav' | 'lib'>('lib');
  const [lib, setLib] = useState<LibrarySound[] | null>(null);
  const [q, setQ] = useState('');
  const [own, setOwn] = useState<{ uri: string; title: string } | null>(null);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    if (!visible) {
      player.pause();
      setPlaying(null);
      setOwn(null);
      setError('');
      return;
    }
    soundsApi
      .list()
      .then((r) => setLib(r.sounds))
      .catch(() => setLib([]));
  }, [visible, player]);
  useEffect(() => {
    if (status.didJustFinish) setPlaying(null);
  }, [status.didJustFinish]);

  async function listen(r: Row) {
    if (playing === r.key) {
      player.pause();
      return setPlaying(null);
    }
    try {
      const uri = await store!.uriOf(r);
      await prepareForListening();
      player.replace({ uri });
      player.play();
      setPlaying(r.key);
    } catch {
      setError('تعذّر تشغيل الصوت');
    }
  }

  async function choose(r: Row) {
    try {
      player.pause();
      onPick({ title: r.title, uri: await store!.uriOf(r), startMs: 0, id: r.id });
      onClose();
    } catch {
      setError('تعذّر تحميل الصوت، تأكد من النت');
    }
  }

  async function fromPhone() {
    setError('');
    player.pause();
    setPlaying(null);
    try {
      setOwn(await pickAudioFile());
    } catch {
      setError('تعذّر فتح الملف');
    }
  }

  const rows: Row[] =
    tab === 'fav'
      ? (store?.favorites ?? []).map((f) => ({ ...f, fav: f }))
      : (lib ?? []).map((s) => ({ key: s.id, title: s.title, seconds: s.duration, id: s.id }));
  const shown = rows.filter((r) => r.title.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="إغلاق" />
      <View style={styles.sheet}>
        {own ? (
          <PartPicker
            sound={own}
            onBack={() => setOwn(null)}
            onDone={(startMs) => {
              onPick({ title: own.title, uri: own.uri, startMs });
              onClose();
            }}
          />
        ) : (
          <>
            <View style={styles.tabs}>
              {(
                [
                  ['lib', 'المكتبة'],
                  ['fav', 'مفضلتي'],
                ] as const
              ).map(([k, label]) => (
                <Pressable key={k} onPress={() => setTab(k)} style={[styles.tab, tab === k && styles.tabOn]}>
                  <Text style={styles.tabText}>{label}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => void fromPhone()} style={styles.tab} accessibilityLabel="صوت من الجوال">
                <Text style={styles.tabText}>من الجوال</Text>
              </Pressable>
            </View>
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder="بحث"
              placeholderTextColor={colors.textFaint}
              style={styles.search}
            />
            {current ? (
              <Pressable
                style={styles.row}
                onPress={() => {
                  onPick(null);
                  onClose();
                }}
              >
                <Ionicons name="close-circle" size={24} color={colors.danger} />
                <Text style={styles.name}>إزالة الصوت «{current.title}»</Text>
              </Pressable>
            ) : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            {tab === 'lib' && lib === null ? (
              <ActivityIndicator color={colors.primaryLight} style={{ margin: spacing.lg }} />
            ) : (
              <FlatList
                data={shown}
                extraData={[playing, store?.favorites]}
                keyExtractor={(r) => r.key}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={styles.empty}>
                    {tab === 'lib' ? 'المكتبة فاضية حالياً.' : 'احفظ أصوات تعجبك وتلقاها هنا.'}
                  </Text>
                }
                renderItem={({ item }) => (
                  <View style={styles.row}>
                    <Pressable
                      onPress={() => void listen(item)}
                      style={styles.play}
                      accessibilityLabel={playing === item.key ? 'إيقاف' : `استماع ${item.title}`}
                    >
                      <Ionicons name={playing === item.key ? 'pause' : 'play'} size={18} color="#fff" />
                    </Pressable>
                    <Pressable style={{ flex: 1 }} onPress={() => void choose(item)} accessibilityLabel={item.title}>
                      <Text style={styles.name} numberOfLines={1}>
                        {item.title}
                      </Text>
                      {item.seconds ? <Text style={styles.time}>{mmss(item.seconds)}</Text> : null}
                    </Pressable>
                    <Pressable
                      hitSlop={10}
                      onPress={() => {
                        if (item.fav) void store?.remove(item.key);
                        else if (store?.isSaved(item.id)) {
                          const f = store.favorites.find((x) => x.id === item.id);
                          if (f) void store.remove(f.key);
                        } else void store?.save({ title: item.title, seconds: item.seconds, id: item.id });
                      }}
                      accessibilityLabel="مفضلة"
                    >
                      <Ionicons
                        name={item.fav || store?.isSaved(item.id) ? 'heart' : 'heart-outline'}
                        size={24}
                        color={colors.primaryLight}
                      />
                    </Pressable>
                  </View>
                )}
              />
            )}
          </>
        )}
      </View>
    </Modal>
  );
}

/** Which part of a phone file: slide to where it should start. */
export function PartPicker({
  sound,
  onBack,
  onDone,
  action = 'استخدام',
}: {
  sound: { uri: string; title: string };
  onBack: () => void;
  onDone: (startMs: number, totalMs: number) => void;
  action?: string;
}) {
  const player = useAudioPlayer({ uri: sound.uri }, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [width, setWidth] = useState(0);
  const [start, setStart] = useState(0);
  const total = status.duration || 0;
  const latest = useRef({ width, start, total, player });
  latest.current = { width, start, total, player };

  useEffect(() => {
    void prepareForListening().then(() => player.play());
  }, [player]);

  const pan = useRef(
    (() => {
      let from = 0;
      let to = 0;
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          from = to = latest.current.start;
        },
        onPanResponderMove: (_, g) => {
          const l = latest.current;
          if (!l.width || !l.total) return;
          to = Math.max(0, Math.min(Math.max(0, l.total - 1), from + (g.dx / l.width) * l.total));
          setStart(to);
        },
        onPanResponderRelease: () => {
          void latest.current.player.seekTo(to).then(() => latest.current.player.play());
        },
      });
    })(),
  ).current;

  const x = (s: number) => (total ? (s / total) * width : 0);
  return (
    <View style={{ gap: spacing.lg, padding: spacing.md }}>
      <Text style={styles.partTitle} numberOfLines={1}>
        🎵 {sound.title}
      </Text>
      <Text style={styles.empty}>اسحب المؤشر للمكان اللي يبدأ منه الصوت</Text>
      <View style={styles.line} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={styles.rail} />
        <View style={[styles.played, { left: x(start), width: Math.max(0, x(status.currentTime) - x(start)) }]} />
        <View {...pan.panHandlers} style={[styles.knob, { left: x(start) - 22 }]} accessibilityLabel="بداية الصوت">
          <View style={styles.knobDot} />
        </View>
      </View>
      <Text style={styles.partTime}>
        يبدأ من {mmss(start)} · الطول {mmss(total)}
      </Text>
      <Pressable
        style={[styles.use, !total && { opacity: 0.5 }]}
        disabled={!total}
        onPress={() => {
          player.pause();
          onDone(Math.round(start * 1000), Math.round(total * 1000));
        }}
        accessibilityRole="button"
      >
        <Text style={styles.useText}>{action}</Text>
      </Pressable>
      <Pressable onPress={onBack} style={{ alignItems: 'center' }}>
        <Text style={styles.time}>رجوع</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    height: '65%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  tabs: { flexDirection: 'row', gap: spacing.sm },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
  tabOn: { backgroundColor: colors.primary },
  tabText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  search: {
    color: colors.text,
    fontSize: 15,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    textAlign: 'right',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 10 },
  play: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: 16, fontWeight: '600', textAlign: alignRight },
  time: { color: colors.textMuted, fontSize: 13, textAlign: alignRight },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', padding: spacing.sm },
  error: { color: colors.danger, fontSize: 13, textAlign: 'center' },
  partTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  partTime: { color: colors.text, fontSize: 14, textAlign: 'center' },
  line: { height: 44, justifyContent: 'center', direction: 'ltr' },
  rail: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceRaised },
  played: { position: 'absolute', height: 6, borderRadius: 3, backgroundColor: colors.primaryLight },
  knob: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  knobDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  use: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingVertical: 12, alignItems: 'center' },
  useText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
