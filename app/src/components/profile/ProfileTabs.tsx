import { useMemo, useState } from 'react';
import { Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useChatLocked, useMessages, useStoryPosts } from '@/chat/ChatProvider';
import { ChatMessage, StoryRef } from '@/chat/engine';
import { useMediaUri } from '@/chat/media/useMediaUri';
import { AttachmentBody } from '@/components/chat/AttachmentBody';
import { VoicePlayer } from '@/components/chat/VoicePlayer';
import { alignRight, colors, radius, spacing } from '@/theme';

type Tab = 'posts' | 'media' | 'files' | 'links' | 'voice';
const TABS: { key: Tab; label: string }[] = [
  { key: 'posts', label: 'المنشورات' },
  { key: 'media', label: 'الوسائط' },
  { key: 'files', label: 'الملفات' },
  { key: 'links', label: 'الروابط' },
  { key: 'voice', label: 'الرسائل الصوتية' },
];
const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;

/**
 * The tabs under a friend's profile, like Telegram. Built on this phone from the
 * encrypted chat (the server knows nothing). View-once and deleted messages
 * are left out. «المنشورات» shows their stories once stories ship.
 */
export function ProfileTabs({ peer }: { peer: string }) {
  const locked = useChatLocked(peer);
  // What is in a locked chat doesn't show here either.
  if (locked) return <Empty icon="lock-closed-outline" text="المحادثة مقفلة" />;
  return <Tabs peer={peer} />;
}

function Tabs({ peer }: { peer: string }) {
  const { messages } = useMessages(peer);
  const posts = useStoryPosts(peer);
  const [picked, setPicked] = useState<Tab | null>(null);
  // Stories first when there are any (like Telegram), until the user picks a tab.
  const tab: Tab = picked ?? (posts.length ? 'posts' : 'media');
  const setTab = setPicked;

  const groups = useMemo(() => {
    const live = (messages ?? []).filter((m) => !m.deleted && m.text !== null && !m.file?.once).reverse();
    const links: { url: string; m: ChatMessage }[] = [];
    for (const m of live) {
      if (m.kind !== 'text' || !m.text) continue;
      for (const url of m.text.match(URL_RE) ?? []) links.push({ url: url.replace(/[).,!?؟،]+$/, ''), m });
    }
    return {
      media: live.filter((m) => m.file && (m.file.kind === 'image' || m.file.kind === 'video')),
      files: live.filter((m) => m.file?.kind === 'file' || m.file?.kind === 'audio'),
      voice: live.filter((m) => m.file?.kind === 'voice'),
      links,
    };
  }, [messages]);

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
        {TABS.map((t) => (
          <Pressable
            key={t.key}
            onPress={() => setTab(t.key)}
            style={[styles.tab, tab === t.key && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
          >
            <Text style={[styles.tabText, tab === t.key && styles.tabTextOn]}>{t.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {tab === 'posts' &&
        (posts.length ? (
          <View style={styles.grid}>
            {posts.map((s) => (
              <PostTile key={s.sid} s={s} peer={peer} />
            ))}
          </View>
        ) : (
          <Empty icon="images-outline" text="ما فيه منشورات بعد" />
        ))}

      {tab === 'media' &&
        (groups.media.length ? (
          <View style={styles.grid}>
            {groups.media.map((m) => (
              <MediaTile key={m.id} m={m} />
            ))}
          </View>
        ) : (
          <Empty icon="image-outline" text="ما فيه صور أو فيديوهات" />
        ))}

      {tab === 'files' &&
        (groups.files.length ? (
          <View style={styles.list}>
            {groups.files.map((m) => (
              <View key={m.id} style={styles.item}>
                <AttachmentBody m={m} />
              </View>
            ))}
          </View>
        ) : (
          <Empty icon="document-outline" text="ما فيه ملفات" />
        ))}

      {tab === 'links' &&
        (groups.links.length ? (
          <View style={styles.list}>
            {groups.links.map(({ url, m }, i) => (
              <Pressable
                key={`${m.id}-${i}`}
                style={[styles.item, styles.link]}
                onPress={() => void Linking.openURL(url)}
              >
                <Ionicons name="link" size={20} color={colors.primaryLight} />
                <Text style={styles.linkText} numberOfLines={2}>
                  {url}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Empty icon="link-outline" text="ما فيه روابط" />
        ))}

      {tab === 'voice' &&
        (groups.voice.length ? (
          <View style={styles.list}>
            {groups.voice.map((m) => (
              <View key={m.id} style={styles.item}>
                <Text style={styles.who}>{m.mine ? 'أنت' : ''}</Text>
                <VoicePlayer m={m} />
              </View>
            ))}
          </View>
        ) : (
          <Empty icon="mic-outline" text="ما فيه رسائل صوتية" />
        ))}
    </View>
  );
}

function PostTile({ s, peer }: { s: StoryRef; peer: string }) {
  const uri = useMediaUri(s.local);
  return (
    <Pressable style={[styles.tile, styles.post]} onPress={() => router.push(`/story/${peer}?sid=${s.sid}`)}>
      {s.kind === 'text' ? (
        <LinearGradient colors={s.bg ?? ['#7B3FE4', '#4A1FA8']} style={[StyleSheet.absoluteFill, styles.postText]}>
          <Text style={styles.postTextLabel} numberOfLines={4}>
            {s.text}
          </Text>
        </LinearGradient>
      ) : uri && s.kind === 'image' ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <Ionicons name={s.kind === 'video' ? 'videocam' : 'image'} size={28} color={colors.textMuted} />
      )}
      {s.pinned && (
        <View style={styles.play}>
          <Ionicons name="bookmark" size={12} color="#fff" />
        </View>
      )}
    </Pressable>
  );
}

function MediaTile({ m }: { m: ChatMessage }) {
  const uri = useMediaUri(m.local);
  const video = m.file?.kind === 'video';
  return (
    <Pressable style={styles.tile} onPress={() => router.push(`/media/${m.peer}/${m.id}`)}>
      {uri && !video ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <Ionicons name={video ? 'videocam' : 'image'} size={28} color={colors.textMuted} />
      )}
      {video && (
        <View style={styles.play}>
          <Ionicons name="play" size={14} color="#fff" />
        </View>
      )}
    </Pressable>
  );
}

function Empty({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={36} color={colors.textFaint} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { gap: spacing.xs, paddingVertical: spacing.sm },
  tab: { paddingHorizontal: spacing.md, height: 36, borderRadius: 18, justifyContent: 'center' },
  tabOn: { backgroundColor: colors.surface },
  tabText: { color: colors.textMuted, fontSize: 15 },
  tabTextOn: { color: colors.primaryLight, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 3 },
  tile: {
    width: '32.6%',
    aspectRatio: 1,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  post: { aspectRatio: 0.66 },
  postText: { alignItems: 'center', justifyContent: 'center', padding: 6 },
  postTextLabel: { color: '#fff', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  play: {
    position: 'absolute',
    bottom: 6,
    end: 6,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 10,
    padding: 3,
  },
  list: { gap: spacing.sm },
  item: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.sm },
  link: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  linkText: { color: colors.primaryLight, fontSize: 15, flex: 1, writingDirection: 'ltr', textAlign: 'left' },
  who: { color: colors.textMuted, fontSize: 12, textAlign: alignRight },
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  emptyText: { color: colors.textMuted, fontSize: 15 },
});
