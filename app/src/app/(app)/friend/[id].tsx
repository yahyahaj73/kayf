import { useCallback, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { Friend, MuteChoice, socialApi } from '@/api/endpoints';
import { useChatEngine, usePresence } from '@/chat/ChatProvider';
import { useStartCall } from '@/calls/start';
import { VerifiedName } from '@/components/VerifiedName';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { ChatMenuButton } from '@/components/chat/ChatMenu';
import { ProfileTabs } from '@/components/profile/ProfileTabs';
import { Sheet } from '@/components/Sheet';
import { profileColor } from '@/profile/colors';
import { useProfilePhoto } from '@/profile/useProfilePhoto';
import { Screen } from '@/components/Screen';
import { MUTE_OPTIONS } from '@/lib/mute';
import { notice } from '@/lib/confirm';
import { presenceText } from '@/lib/presence-text';
import { alignRight, colors, radius, spacing } from '@/theme';

function muteLabel(until?: string | null) {
  if (!until) return null;
  if (until === 'always') return 'مكتوم';
  const d = new Date(until);
  if (d.getTime() <= Date.now()) return null;
  return `مكتوم حتى ${d.toLocaleString('ar', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`;
}

/**
 * A friend's profile like Telegram: their cover (or profile colour), photo,
 * name (or the name I gave them), last seen; مراسلة · كتم · مكالمة; username +
 * bio; tabs built on this phone from our chat. «إضافة جهة اتصال» gives them a
 * name only I see.
 */
export default function FriendProfile() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const peer = String(id);
  const engine = useChatEngine();
  const startCall = useStartCall();
  const presence = usePresence(peer);
  const [friend, setFriend] = useState<Friend | null>(null);
  // «إضافة جهة اتصال» from the ⋮ menu opens straight on the name.
  const [editing, setEditing] = useState(edit === '1');
  const [name, setName] = useState('');
  const [muteOpen, setMuteOpen] = useState(false);
  const cover = useProfilePhoto(peer, 'cover', friend?.coverV);

  const load = useCallback(async () => {
    const { friends } = await socialApi.friends().catch(() => ({ friends: [] as Friend[] }));
    const f = friends.find((x) => x.id === peer) ?? null;
    setFriend(f);
    setName(f?.customName ?? '');
  }, [peer]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function saveName() {
    try {
      await socialApi.setFriendName(peer, name.trim() || null);
      setEditing(false);
      await load();
      await engine?.refreshFriends(); // chats list + chat header use it too
    } catch {
      notice('تعذّر حفظ الاسم');
    }
  }

  async function mute(choice: MuteChoice) {
    try {
      const { mutedUntil } = await socialApi.mute(peer, choice);
      setFriend((f) => (f ? { ...f, mutedUntil } : f));
    } catch {
      notice('تعذّر تغيير الكتم');
    }
  }

  if (!friend) return <Screen>{null}</Screen>;
  const muted = muteLabel(friend.mutedUntil);
  const c = profileColor(friend.color);

  const action = (
    icon: React.ComponentProps<typeof Ionicons>['name'],
    label: string,
    onPress?: () => void,
    soon?: boolean,
  ) => (
    <Pressable
      style={[styles.action, soon && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={22} color="#fff" />
      <Text style={styles.actionText}>{label}</Text>
      {soon && <Text style={styles.soon}>قريباً</Text>}
    </Pressable>
  );

  return (
    <Screen edges={['bottom']} padded={false}>
      <Stack.Screen
        options={{
          title: '',
          headerTransparent: true,
          headerTintColor: '#fff',
          headerStyle: { backgroundColor: 'transparent' },
          headerRight: () => <ChatMenuButton peer={peer} color="#fff" />,
        }}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.head}>
          {cover ? (
            <>
              <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} resizeMode="cover" />
              <LinearGradient colors={['rgba(0,0,0,0.15)', 'rgba(0,0,0,0.65)']} style={StyleSheet.absoluteFill} />
            </>
          ) : (
            <LinearGradient
              colors={c.colors}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          )}
          <Avatar name={friend.displayName} size={96} id={peer} v={friend.avatarV} color={friend.color} />
          <VerifiedName name={friend.displayName} badge={friend.badge} style={styles.name} size={26} moving />
          <Text style={styles.status}>{presenceText(presence) ?? ''}</Text>
          <View style={styles.actions}>
            {action('chatbubble', 'مراسلة', () => router.push(`/chat/${peer}`))}
            {muted
              ? action('notifications-off', 'إلغاء الكتم', () => void mute('off'))
              : action('notifications', 'كتم', () => setMuteOpen(true))}
            {action('call', 'مكالمة', friend.deleted ? undefined : () => startCall(peer))}
            {action('videocam', 'فيديو', friend.deleted ? undefined : () => startCall(peer, true))}
          </View>
        </View>

        <View style={styles.inner}>
          {muted ? <Text style={styles.mutedLine}>{muted}</Text> : null}
          <View style={styles.card}>
            <Text style={[styles.value, styles.ltr]}>@{friend.username}</Text>
            <Text style={styles.label}>اسم المستخدم</Text>
            {friend.customName ? (
              <>
                <View style={styles.sep} />
                <Text style={styles.value}>{friend.realName}</Text>
                <Text style={styles.label}>اسمه في حسابه</Text>
              </>
            ) : null}
            {friend.bio ? (
              <>
                <View style={styles.sep} />
                <Text style={styles.value}>{friend.bio}</Text>
                <Text style={styles.label}>النبذة</Text>
              </>
            ) : null}
          </View>

          {editing ? (
            <View style={styles.card}>
              <Text style={styles.label}>الاسم اللي يظهر لك</Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={setName}
                placeholder={friend.realName ?? friend.displayName}
                placeholderTextColor={colors.textFaint}
                maxLength={64}
                autoFocus
              />
              <Text style={styles.muted}>يشوفه أنت بس، في كل مكان. اتركه فاضي عشان يرجع اسمه الأصلي.</Text>
              <View style={styles.row}>
                <Button title="حفظ" onPress={saveName} style={{ flex: 1 }} />
                <Button title="إلغاء" variant="ghost" onPress={() => setEditing(false)} style={{ flex: 1 }} />
              </View>
            </View>
          ) : null}

          <ProfileTabs peer={peer} />
        </View>
      </ScrollView>
      <Sheet
        visible={muteOpen}
        title="كتم الإشعارات"
        options={MUTE_OPTIONS.map((o) => ({ key: o.key, label: o.label, icon: 'notifications-off-outline' as const }))}
        onPick={(k) => {
          setMuteOpen(false);
          void mute(k as MuteChoice);
        }}
        onClose={() => setMuteOpen(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { paddingBottom: spacing.xl },
  head: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: 96,
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.md,
    overflow: 'hidden',
  },
  inner: { padding: spacing.md, gap: spacing.md },
  name: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: spacing.sm },
  status: { color: 'rgba(255,255,255,0.8)', fontSize: 14 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, alignSelf: 'stretch' },
  action: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  actionText: { color: '#fff', fontSize: 13 },
  soon: { color: 'rgba(255,255,255,0.75)', fontSize: 10 },
  mutedLine: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  muted: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
  label: { color: colors.primaryLight, fontSize: 13, fontWeight: '700', textAlign: alignRight },
  value: { color: colors.text, fontSize: 16, textAlign: alignRight },
  ltr: { writingDirection: 'ltr' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.sm },
  input: {
    color: colors.text,
    fontSize: 17,
    paddingVertical: spacing.sm,
    textAlign: 'right',
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
});
