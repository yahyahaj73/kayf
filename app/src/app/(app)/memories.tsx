import { useState } from 'react';
import { FlatList, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useVideoPlayer, VideoView } from 'expo-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useChatEngine, useMemories } from '@/chat/ChatProvider';
import type { Memory } from '@/chat/engine';
import { mediaContent } from '@/chat/media/storage';
import { useMediaUri } from '@/chat/media/useMediaUri';
import { EmptyState } from '@/components/EmptyState';
import { setOutgoing } from '@/camera/outgoing';
import { Screen } from '@/components/Screen';
import { confirm } from '@/lib/confirm';
import { setPendingStory } from '@/stories/pending';
import { colors, spacing } from '@/theme';

/**
 * «ذكرياتي» (like Snapchat Memories): photos and videos I kept from the in-app
 * camera. On this phone, encrypted, and in the encrypted backup.
 */
export default function MemoriesScreen() {
  const memories = useMemories();
  const [open, setOpen] = useState<Memory | null>(null);
  return (
    <Screen edges={['bottom']} padded={false}>
      <Stack.Screen options={{ title: 'ذكرياتي' }} />
      {memories.length === 0 ? (
        <EmptyState icon="images-outline" title="ما فيه ذكريات بعد" text="صوّر من تبويب الكاميرا واضغط «حفظ»." />
      ) : (
        <FlatList
          data={memories}
          numColumns={3}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ gap: 2, padding: 2 }}
          columnWrapperStyle={{ gap: 2 }}
          renderItem={({ item }) => <Tile m={item} onPress={() => setOpen(item)} />}
        />
      )}
      {open && <Viewer m={open} onClose={() => setOpen(null)} />}
    </Screen>
  );
}

function Tile({ m, onPress }: { m: Memory; onPress: () => void }) {
  const uri = useMediaUri(m.local);
  return (
    <Pressable style={styles.tile} onPress={onPress} accessibilityLabel={m.kind === 'video' ? 'فيديو' : 'صورة'}>
      {uri && m.kind === 'image' ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <Ionicons name="videocam" size={28} color={colors.textMuted} />
      )}
      {m.waiting ? (
        <Ionicons
          name="cloud-upload-outline"
          size={18}
          color="#fff"
          style={styles.waiting}
          accessibilityLabel="تنرفع للسيرفر"
        />
      ) : null}
      {m.kind === 'video' && (
        <Text style={styles.dur}>
          {m.duration ? `${Math.floor(m.duration / 60)}:${String(m.duration % 60).padStart(2, '0')}` : ''}
        </Text>
      )}
    </Pressable>
  );
}

function Viewer({ m, onClose }: { m: Memory; onClose: () => void }) {
  const engine = useChatEngine();
  const uri = useMediaUri(m.local);
  const player = useVideoPlayer(m.kind === 'video' && uri ? uri : null, (p) => p.play());

  const picked = async () => {
    const c = await mediaContent(m.local);
    return {
      bytes: c.bytes,
      file: c.file,
      info: {
        kind: m.kind,
        name: m.kind === 'video' ? 'video.mp4' : 'photo.jpg',
        mime: m.mime,
        size: c.size,
        width: m.width,
        height: m.height,
        duration: m.duration,
      },
    };
  };

  async function remove() {
    const ok = await confirm('حذف من ذكرياتي', 'تنحذف من كل أجهزتك.', [
      { label: 'حذف', value: 'yes', destructive: true },
    ]);
    if (ok !== 'yes') return;
    await engine?.memories.remove(m.id);
    onClose();
  }

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.viewer} edges={['top', 'bottom']}>
        <View style={styles.media}>
          {m.kind === 'video' ? (
            <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" />
          ) : uri ? (
            <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
          ) : null}
          <Pressable style={styles.close} onPress={onClose} hitSlop={12} accessibilityLabel="إغلاق">
            <Ionicons name="close" size={30} color="#fff" />
          </Pressable>
        </View>
        <View style={styles.actions}>
          <Action
            icon="paper-plane"
            label="إرسال إلى"
            onPress={() => {
              setOutgoing({
                kind: m.kind === 'video' ? 'video' : 'image',
                preview: uri ?? undefined,
                files: [picked],
                once: false,
              });
              onClose();
              router.push('/send-to');
            }}
          />
          <Action
            icon="add-circle"
            label="قصتي"
            onPress={async () => {
              setPendingStory({
                kind: m.kind === 'video' ? 'video' : 'image',
                preview: uri ?? undefined,
                load: picked,
              });
              onClose();
              router.push('/story/new');
            }}
          />
          <Action icon="trash-outline" label="حذف" onPress={() => void remove()} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function Action({
  icon,
  label,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.action} onPress={onPress} accessibilityLabel={label}>
      <Ionicons name={icon} size={24} color="#fff" />
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1 / 3,
    aspectRatio: 0.75,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  waiting: { position: 'absolute', top: 4, start: 6 },
  dur: { position: 'absolute', bottom: 4, end: 6, color: '#fff', fontSize: 12, fontWeight: '700' },
  viewer: { flex: 1, backgroundColor: '#000' },
  media: { flex: 1 },
  close: { position: 'absolute', top: spacing.md, start: spacing.md },
  actions: { flexDirection: 'row', justifyContent: 'space-around', padding: spacing.md },
  action: { alignItems: 'center', gap: 4, padding: spacing.sm },
  actionText: { color: '#fff', fontSize: 13 },
});
