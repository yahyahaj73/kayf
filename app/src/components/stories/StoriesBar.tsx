import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@/auth/AuthProvider';
import { useChatEngine, useStoryGroups } from '@/chat/ChatProvider';
import { Avatar } from '@/components/Avatar';
import { colors, spacing } from '@/theme';

/** «إضافة قصة»: the story camera on phones (Telegram-style); text / gallery on the web. */
const addStory = () => router.push(Platform.OS === 'web' ? '/story/new' : '/story/camera');

/** Story circles at the top of «المحادثات», like Telegram: mine first. */
export function StoriesBar() {
  const { state } = useAuth();
  const me = state.status === 'signedIn' ? state.user : null;
  const engine = useChatEngine();
  const groups = useStoryGroups();
  if (!me) return null;
  const mine = groups.find((g) => g.owner === 'me');
  const others = groups.filter((g) => g.owner !== 'me');

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.row}
      >
        <Pressable
          style={styles.item}
          onPress={() => (mine ? router.push('/story/me') : addStory())}
          onLongPress={() => addStory()}
          accessibilityLabel="قصتي"
        >
          <View style={[styles.ring, mine ? styles.ringMine : styles.ringNone]}>
            <Avatar name={me.displayName} size={56} id={me.id} v={me.avatarV} color={me.color} />
          </View>
          <Pressable style={styles.plus} onPress={() => addStory()} hitSlop={6} accessibilityLabel="قصة جديدة">
            <Ionicons name="add" size={16} color="#fff" />
          </Pressable>
          <Text style={styles.name} numberOfLines={1}>
            قصتي
          </Text>
        </Pressable>
        {others.map((g) => {
          const f = engine?.friend(g.owner);
          return (
            <Pressable key={g.owner} style={styles.item} onPress={() => router.push(`/story/${g.owner}`)}>
              <View style={[styles.ring, g.unseen ? styles.ringNew : styles.ringSeen]}>
                <Avatar name={f?.name ?? '…'} size={56} id={g.owner} v={f?.avatarV} color={f?.color} />
              </View>
              <Text style={styles.name} numberOfLines={1}>
                {f?.name ?? '…'}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  row: { gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  item: { width: 68, alignItems: 'center', gap: 4 },
  ring: { padding: 3, borderRadius: 34, borderWidth: 2.5 },
  ringNew: { borderColor: colors.primaryLight },
  ringSeen: { borderColor: colors.border },
  ringMine: { borderColor: colors.primary },
  ringNone: { borderColor: 'transparent' },
  plus: {
    position: 'absolute',
    top: 44,
    end: 2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.textMuted, fontSize: 12, maxWidth: 68 },
});
