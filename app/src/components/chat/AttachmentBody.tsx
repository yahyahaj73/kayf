import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine } from '@/chat/ChatProvider';
import { ChatMessage } from '@/chat/engine';
import { openFile } from '@/chat/media/open-file';
import { mediaUri } from '@/chat/media/storage';
import { useMediaUri } from '@/chat/media/useMediaUri';
import { colors, radius, spacing } from '@/theme';
import { ExtrasChips } from './MediaExtras';
import { VoicePlayer } from './VoicePlayer';

const mb = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const secs = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

/** The inside of a bubble that carries a photo, video, file, voice or video message. */
/** `onLongPress` opens the message actions (the inner tap targets would swallow it otherwise). */
export function AttachmentBody({ m, onLongPress }: { m: ChatMessage; onLongPress?: () => void }) {
  const engine = useChatEngine();
  const f = m.file!;
  const uri = useMediaUri(m.local);
  const open = () => router.push(`/media/${m.peer}/${m.id}`);

  if (m.fileState === 'viewed') {
    return (
      <View style={styles.row}>
        <Ionicons name="eye-off-outline" size={20} color={colors.textMuted} />
        <Text style={styles.muted}>{f.kind === 'voice' ? 'رسالة صوتية تم سماعها' : 'تم العرض'}</Text>
      </View>
    );
  }

  const busy = m.fileState === 'downloading' || (m.mine && m.status === 'pending' && !f.fid);
  // Big uploads: how far it got (sent in 2 MB pieces).
  const up = m.mine && m.status === 'pending' ? engine?.progress.get(m.id) : undefined;
  const pct = up !== undefined ? `${Math.round(up * 100)}%` : null;

  // View once: a closed envelope until opened.
  if (f.once) {
    const label = {
      image: 'صورة',
      video: 'فيديو',
      voice: 'رسالة صوتية',
      videonote: 'رسالة فيديو',
      audio: 'موسيقى',
      sticker: 'ملصق',
      file: 'ملف',
    }[f.kind];
    return (
      <Pressable
        onLongPress={onLongPress}
        style={styles.row}
        onPress={f.kind === 'file' ? undefined : open}
        accessibilityHint="تُعرض مرة واحدة"
      >
        <View style={styles.onceIcon}>
          <Ionicons name="flame" size={20} color="#fff" />
        </View>
        <View>
          <Text style={styles.title}>{label} · مرة واحدة</Text>
          <Text style={styles.muted}>{m.mine ? 'تختفي بعد ما يشوفها صديقك' : 'اضغط للعرض، ثم تختفي'}</Text>
        </View>
      </Pressable>
    );
  }

  if (f.kind === 'voice') return <VoicePlayer m={m} />;
  if (f.kind === 'audio') return <VoicePlayer m={m} title={f.name.replace(/\.[a-z0-9]{2,4}$/i, '')} />;

  if (f.kind === 'image' || f.kind === 'video' || f.kind === 'videonote') {
    const ratio = f.width && f.height ? f.width / f.height : 1;
    const w = f.kind === 'videonote' ? 200 : 240;
    const h = f.kind === 'videonote' ? 200 : Math.min(320, Math.max(140, w / ratio));
    const picture = (
      <Pressable
        onLongPress={onLongPress}
        onPress={() => (m.local ? open() : engine?.download(m.peer, m.id))}
        style={[styles.media, { width: w, height: h }, f.kind === 'videonote' && { borderRadius: 100 }]}
      >
        {uri && f.kind === 'image' ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            resizeMethod="resize"
            resizeMultiplier={1.5}
          />
        ) : null}
        {f.kind !== 'image' && m.local ? <Ionicons name="play-circle" size={56} color="rgba(255,255,255,0.9)" /> : null}
        {!m.local && !busy ? (
          <View style={styles.dl}>
            <Ionicons name="arrow-down-circle" size={44} color="#fff" />
            <Text style={styles.dlText}>{mb(f.size)}</Text>
          </View>
        ) : null}
        {busy ? <ActivityIndicator color="#fff" /> : null}
        {pct ? <Text style={styles.dlText}>{pct}</Text> : null}
        {f.duration ? <Text style={styles.badge}>{secs(f.duration)}</Text> : null}
      </Pressable>
    );
    if (!f.link && !f.sound) return picture;
    return (
      <View style={{ width: w }}>
        {picture}
        <ExtrasChips extras={f} uri={engine?.chatSettings(m.peer).noShare ? null : uri} />
      </View>
    );
  }

  // Any other file.
  return (
    <Pressable
      onLongPress={onLongPress}
      style={styles.row}
      onPress={async () => {
        const local = m.local ?? (await engine?.download(m.peer, m.id));
        if (local) await openFile(await mediaUri(local), f.mime, f.name);
      }}
    >
      <View style={styles.fileIcon}>
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Ionicons name={m.local ? 'document' : 'arrow-down'} size={22} color="#fff" />
        )}
      </View>
      <View style={{ flexShrink: 1 }}>
        <Text style={styles.title} numberOfLines={2}>
          {f.name}
        </Text>
        <Text style={styles.muted}>{pct ? `${pct} · ${mb(f.size)}` : mb(f.size)}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 2, minWidth: 180 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  muted: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  onceIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  media: {
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dl: { alignItems: 'center', gap: 4 },
  dlText: { color: '#fff', fontSize: 12 },
  badge: {
    position: 'absolute',
    bottom: 6,
    start: 6,
    color: '#fff',
    fontSize: 11,
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 6,
    borderRadius: 8,
    overflow: 'hidden',
  },
});
