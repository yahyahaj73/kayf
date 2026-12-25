import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine, usePresence } from '@/chat/ChatProvider';
import { Avatar } from '@/components/Avatar';
import { presenceText } from '@/lib/presence-text';
import { colors, spacing } from '@/theme';
import { useStartCall } from '@/calls/start';
import { ChatMenuButton } from './ChatMenu';

const hasWebRtc = typeof globalThis.RTCPeerConnection === 'function';

/** Name, «يكتب… / متصل الآن / آخر ظهور». */
export function ChatHeader({ peer, name, typing }: { peer: string; name: string; typing: boolean }) {
  const presence = usePresence(peer);
  const f = useChatEngine()?.friend(peer);
  const status = typing ? 'يكتب…' : (presenceText(presence) ?? '');
  const highlight = typing || presence?.online;
  const startCall = useStartCall();
  return (
    <View style={styles.header}>
      <Pressable onPress={() => router.back()} hitSlop={10} accessibilityLabel="رجوع">
        <Ionicons name="chevron-forward" size={28} color={colors.text} />
      </Pressable>
      {/* Tap the name for the friend's profile (username, bio, «تعديل الاسم»). */}
      <Pressable
        style={styles.who}
        onPress={() => router.push(`/friend/${peer}`)}
        accessibilityRole="button"
        accessibilityHint="الملف الشخصي"
      >
        <Avatar name={name} size={40} id={peer} v={f?.avatarV} color={f?.color} />
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.sub, highlight && { color: colors.primaryLight }]} numberOfLines={1}>
            {status}
          </Text>
        </View>
      </Pressable>
      {Platform.OS !== 'web' || hasWebRtc ? (
        <>
          <Pressable
            onPress={() => startCall(peer, true)}
            hitSlop={8}
            disabled={!!f?.deleted}
            accessibilityLabel="مكالمة فيديو"
            style={{ padding: 4, opacity: f?.deleted ? 0.4 : 1 }}
          >
            <Ionicons name="videocam-outline" size={25} color={colors.text} />
          </Pressable>
          <Pressable
            onPress={() => startCall(peer)}
            hitSlop={8}
            disabled={!!f?.deleted}
            accessibilityLabel="مكالمة صوتية"
            style={{ padding: 4, opacity: f?.deleted ? 0.4 : 1 }}
          >
            <Ionicons name="call-outline" size={23} color={colors.text} />
          </Pressable>
        </>
      ) : null}
      <ChatMenuButton peer={peer} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { color: colors.text, fontSize: 17, fontWeight: '700' },
  sub: { color: colors.textMuted, fontSize: 12 },
});
