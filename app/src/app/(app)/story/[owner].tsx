import { SharpImage } from '@/components/SharpImage';
import { SAVE_PLACE_LABEL, savePlace, saveShot } from '@/camera/save-place';
import { galleryText } from '@/chat/gallery';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { useChatEngine, useStoriesOf, useStoryPosts } from '@/chat/ChatProvider';
import type { StoryRef } from '@/chat/engine';
import { useMediaUri } from '@/chat/media/useMediaUri';
import { useIsOwner } from '@/security/useNoShare';
import { useCaptureNotices } from '@/chat/useCaptureNotices';
import { ExtrasChips } from '@/components/chat/MediaExtras';
import { Avatar } from '@/components/Avatar';
import { confirm } from '@/lib/confirm';
import { useKeyboardInset } from '@/lib/useKeyboardInset';
import { alignRight, colors, radius, spacing } from '@/theme';

const PHOTO_MS = 5_000;

function ago(at: number) {
  const m = Math.max(1, Math.round((Date.now() - at) / 60_000));
  return m < 60 ? `قبل ${m} د` : `قبل ${Math.round(m / 60)} س`;
}

/**
 * Story viewer, like Telegram: bars on top, tap the sides to move, hold to pause.
 * A friend's story: reply (goes to the chat as «ردّ على قصتك») and a screenshot
 * tells the owner. Mine: who viewed it, pin to my profile, delete.
 * `?sid=` opens one story (e.g. a pinned post from the profile).
 */
export default function StoryViewer() {
  const { owner, sid } = useLocalSearchParams<{ owner: string; sid?: string }>();
  const engine = useChatEngine();
  const { state } = useAuth();
  const me = state.status === 'signedIn' ? state.user : null;
  const current = useStoriesOf(owner);
  const posts = useStoryPosts(owner);
  // A pinned post may be older than the current ones: open the list it belongs to.
  const list = sid && !current.some((s) => s.sid === sid) ? posts.slice().reverse() : current;
  const [index, setIndex] = useState(() => Math.max(0, sid ? list.findIndex((s) => s.sid === sid) : 0));
  const story: StoryRef | undefined = list[index];
  const [local, setLocal] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  /** The story just saved to «ذكرياتي» (shows ✓). */
  const [savedSid, setSaved] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [reply, setReply] = useState('');
  const [viewsOpen, setViewsOpen] = useState(false);
  const [views, setViews] = useState<{ id: string; displayName: string; viewedAt: string }[] | null>(null);
  const mine = owner === 'me';
  const friend = mine ? null : engine?.friend(owner);
  const keyboard = useKeyboardInset();
  const uri = useMediaUri(local ?? undefined);
  const started = useRef(0);
  const elapsed = useRef(0);

  const isOwner = useIsOwner();
  useCaptureNotices(!mine && !!story && !isOwner, (what) => void engine?.sendCapture(owner, what, true));

  // Load the file (download + decrypt the first time) and mark it seen.
  useEffect(() => {
    if (!story || !engine?.stories) return;
    setLocal(null);
    setFailed(false);
    setProgress(0);
    elapsed.current = 0;
    started.current = Date.now();
    void engine.stories.markSeen(story);
    engine.stories
      .open(story)
      .then((l) => setLocal(l))
      .catch(() => setFailed(true));
  }, [story?.sid]); // eslint-disable-line react-hooks/exhaustive-deps

  const player = useVideoPlayer(story?.kind === 'video' && uri ? uri : null, (p) => {
    p.loop = false;
    p.play();
  });

  const next = () => (index + 1 < list.length ? setIndex(index + 1) : router.back());
  const prev = () => (index > 0 ? setIndex(index - 1) : null);

  // Timer: photos / text 5 s, videos their own length.
  const ready = story?.kind === 'text' || !!uri || failed;
  useEffect(() => {
    if (!story || !ready || paused || viewsOpen || reply) return;
    started.current = Date.now() - elapsed.current;
    const total =
      story.kind === 'video'
        ? Math.max(1, story.duration ?? 15) * 1000
        : story.seconds
          ? story.seconds * 1000
          : PHOTO_MS;
    const t = setInterval(() => {
      elapsed.current = Date.now() - started.current;
      const p = Math.min(1, elapsed.current / total);
      setProgress(p);
      if (p >= 1) {
        clearInterval(t);
        next();
      }
    }, 80);
    return () => clearInterval(t);
  }, [story?.sid, ready, paused, viewsOpen, reply]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!player) return;
    if (paused || viewsOpen) player.pause();
    else player.play();
  }, [paused, viewsOpen, player]);

  async function openViews() {
    if (!story || !engine?.stories) return;
    setViewsOpen(true);
    setViews(null);
    setViews((await engine.stories.views(story.sid).catch(() => ({ views: [] }))).views);
  }

  const saved = !!story && savedSid === story.sid;

  async function saveToMemories() {
    if (!engine || !story || saved) return;
    setPaused(true);
    try {
      const p = await engine.stories.picked(story);
      if (p) {
        await saveShot(engine, p, story.at);
        setSaved(story.sid);
      }
    } finally {
      setPaused(false);
    }
  }

  async function remove() {
    if (!story || !engine?.stories) return;
    const ok = await confirm('حذف القصة', 'تنحذف من عند الكل.', [{ label: 'حذف', value: 'yes', destructive: true }]);
    if (ok !== 'yes') return;
    await engine.stories.remove(story.sid);
    if (list.length <= 1) router.back();
    else setIndex(Math.max(0, index - 1));
  }

  async function sendReply() {
    const t = reply.trim();
    if (!t || !engine) return;
    await engine.sendText(owner, t, true);
    setReply('');
    router.back();
  }

  if (!story) {
    return (
      <View style={styles.root}>
        <Stack.Screen options={{ headerShown: false }} />
      </View>
    );
  }

  const name = mine ? 'قصتي' : (friend?.name ?? '…');
  return (
    <View style={styles.root}>
      <Stack.Screen options={{ headerShown: false, animation: 'fade' }} />
      {/* Content */}
      {story.kind === 'text' ? (
        <LinearGradient
          colors={story.bg ?? ['#7B3FE4', '#4A1FA8']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFill, styles.center]}
        >
          <Text style={styles.storyText}>{story.text}</Text>
        </LinearGradient>
      ) : failed ? (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Text style={styles.msg}>تعذّر فتح القصة</Text>
        </View>
      ) : !uri ? (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <ActivityIndicator color="#fff" />
        </View>
      ) : story.kind === 'video' ? (
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
      ) : (
        <SharpImage uri={uri} style={StyleSheet.absoluteFill} resizeMode="cover" />
      )}

      {/* Soft shadows so the bars, name and buttons read on any photo. */}
      <LinearGradient colors={['rgba(0,0,0,0.55)', 'transparent']} style={styles.shadeTop} pointerEvents="none" />
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.6)']} style={styles.shadeBottom} pointerEvents="none" />
      {/* Tap zones: in RTL the right side goes back, the left goes forward. */}
      <View style={styles.zones}>
        <Pressable
          style={{ flex: 1 }}
          onPress={prev}
          onLongPress={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
        />
        <Pressable
          style={{ flex: 2 }}
          onPress={next}
          onLongPress={() => setPaused(true)}
          onPressOut={() => setPaused(false)}
        />
      </View>

      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']} pointerEvents="box-none">
        <View style={styles.bars} pointerEvents="none">
          {list.map((s, i) => (
            <View key={s.sid} style={styles.bar}>
              <View style={[styles.barFill, { width: `${i < index ? 100 : i === index ? progress * 100 : 0}%` }]} />
            </View>
          ))}
        </View>
        <View style={styles.head}>
          <Avatar
            name={mine ? (me?.displayName ?? '') : name}
            size={36}
            id={mine ? me?.id : owner}
            v={mine ? me?.avatarV : friend?.avatarV}
            color={mine ? me?.color : friend?.color}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.time}>
              {ago(story.at)}
              {story.pinned ? ' · مثبّتة' : ''}
              {!mine && story.gallery ? ` · ${galleryText(story.kind)}` : ''}
            </Text>
          </View>
          <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="إغلاق">
            <Ionicons name="close" size={30} color="#fff" />
          </Pressable>
        </View>

        <View style={{ flex: 1 }} pointerEvents="none" />
        <ExtrasChips extras={story} uri={uri} onOpen={() => setPaused(true)} onClose={() => setPaused(false)} />
        {mine ? (
          <View style={styles.mineBar}>
            <Pressable style={styles.mineBtn} onPress={() => void openViews()} accessibilityLabel="من شاف">
              <Ionicons name="eye" size={20} color="#fff" />
              <Text style={styles.mineText}>{story.views ?? 0}</Text>
            </Pressable>
            <Pressable
              style={styles.mineBtn}
              onPress={() => void engine?.stories.setPinned(story.sid, !story.pinned)}
              accessibilityLabel={story.pinned ? 'إلغاء التثبيت' : 'تثبيت في ملفي'}
            >
              <Ionicons name={story.pinned ? 'bookmark' : 'bookmark-outline'} size={20} color="#fff" />
              <Text style={styles.mineText}>{story.pinned ? 'مثبّتة' : 'تثبيت'}</Text>
            </Pressable>
            {story.kind !== 'text' && (
              <Pressable
                style={styles.mineBtn}
                onPress={() => void saveToMemories()}
                accessibilityLabel={`حفظ في ${SAVE_PLACE_LABEL[savePlace(engine)]}`}
              >
                <Ionicons name={saved ? 'checkmark' : 'download-outline'} size={20} color="#fff" />
                <Text style={styles.mineText}>
                  {saved ? 'انحفظت' : savePlace(engine) === 'memories' ? 'ذكرياتي' : 'حفظ'}
                </Text>
              </Pressable>
            )}
            <Pressable style={styles.mineBtn} onPress={() => void remove()} accessibilityLabel="حذف">
              <Ionicons name="trash-outline" size={20} color="#fff" />
              <Text style={styles.mineText}>حذف</Text>
            </Pressable>
          </View>
        ) : (
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={[styles.replyRow, { marginBottom: keyboard }]}>
              <TextInput
                style={styles.replyInput}
                value={reply}
                onChangeText={setReply}
                placeholder="ردّ على القصة…"
                placeholderTextColor="rgba(255,255,255,0.6)"
                maxLength={1000}
                onSubmitEditing={() => void sendReply()}
              />
              {!!reply.trim() && (
                <Pressable style={styles.send} onPress={() => void sendReply()} accessibilityLabel="إرسال">
                  <Ionicons name="send" size={20} color="#fff" style={{ transform: [{ scaleX: -1 }] }} />
                </Pressable>
              )}
            </View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>

      <Modal visible={viewsOpen} transparent animationType="slide" onRequestClose={() => setViewsOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setViewsOpen(false)} />
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>شافها {views?.length ?? '…'}</Text>
          {views === null ? (
            <ActivityIndicator color={colors.primaryLight} />
          ) : (
            <FlatList
              data={views}
              keyExtractor={(v) => v.id}
              ListEmptyComponent={<Text style={styles.empty}>ما أحد شافها بعد</Text>}
              renderItem={({ item }) => {
                const f = engine?.friend(item.id);
                return (
                  <View style={styles.viewRow}>
                    <Avatar name={item.displayName} size={36} id={item.id} v={f?.avatarV} color={f?.color} />
                    <Text style={styles.viewName}>{item.displayName}</Text>
                    <Text style={styles.viewTime}>{ago(new Date(item.viewedAt).getTime())}</Text>
                  </View>
                );
              }}
            />
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  shadeTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 160 },
  shadeBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 200 },
  storyText: { color: '#fff', fontSize: 28, fontWeight: '700', textAlign: 'center', padding: spacing.xl },
  msg: { color: '#fff', fontSize: 15 },
  zones: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' },
  overlay: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  bars: { flexDirection: 'row', gap: 4, paddingHorizontal: spacing.sm, paddingTop: spacing.sm },
  bar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
  name: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: alignRight },
  time: { color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: '300', textAlign: alignRight },
  mineBar: { flexDirection: 'row', justifyContent: 'space-around', padding: spacing.md },
  mineBtn: { alignItems: 'center', gap: 4, padding: spacing.sm },
  mineText: { color: '#fff', fontSize: 13 },
  replyRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
  replyInput: {
    flex: 1,
    color: '#fff',
    fontSize: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
    borderRadius: 24,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    textAlign: 'right',
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    maxHeight: '60%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  sheetTitle: { color: colors.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  empty: { color: colors.textMuted, textAlign: 'center', padding: spacing.lg },
  viewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 8 },
  viewName: { color: colors.text, fontSize: 15, flex: 1, textAlign: alignRight },
  viewTime: { color: colors.textMuted, fontSize: 12 },
});
