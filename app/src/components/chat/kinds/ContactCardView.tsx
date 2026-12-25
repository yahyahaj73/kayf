import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAuth } from '@/auth/AuthProvider';
import { useChatEngine } from '@/chat/ChatProvider';
import type { ChatMessage } from '@/chat/engine';
import { Avatar } from '@/components/Avatar';
import { notice } from '@/lib/confirm';
import { alignRight, colors, spacing } from '@/theme';

/** A contact in a chat: an account here (open / add), or a phone number (call / copy). */
export function ContactCardView({ m, onLongPress }: { m: ChatMessage; onLongPress?: () => void }) {
  const engine = useChatEngine();
  const { state } = useAuth();
  const c = m.contact!;
  const me = state.status === 'signedIn' && c.userId === state.user.id;
  const friend = c.userId && !me ? engine?.friend(c.userId) : null;
  const noShare = engine?.chatSettings(m.peer).noShare;

  const button = (label: string, run: () => void) => (
    <Pressable key={label} onPress={run} onLongPress={onLongPress} style={styles.btn} accessibilityRole="button">
      <Text style={styles.btnText}>{label}</Text>
    </Pressable>
  );
  const actions = c.phone
    ? [
        button('اتصال', () => void Linking.openURL(`tel:${c.phone!.replace(/[^+0-9*#]/g, '')}`)),
        ...(noShare
          ? []
          : [button('نسخ الرقم', () => void Clipboard.setStringAsync(c.phone!).then(() => notice('تم نسخ الرقم')))]),
      ]
    : me
      ? []
      : friend && !friend.deleted
        ? [button('مراسلة', () => router.push(`/chat/${c.userId}`))]
        : [button('إضافة صديق', () => router.push(`/search?u=${encodeURIComponent(c.username ?? '')}`))];

  return (
    <View style={{ minWidth: 220 }}>
      <View style={styles.row}>
        {c.userId ? (
          <Avatar name={c.name} size={44} id={c.userId} v={friend?.avatarV} color={friend?.color} />
        ) : (
          <View style={styles.icon}>
            <Ionicons name="person" size={24} color="#fff" />
          </View>
        )}
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.name} numberOfLines={1}>
            {c.name}
          </Text>
          <Text style={styles.sub}>{c.phone ?? `@${c.username ?? ''}`}</Text>
        </View>
      </View>
      {actions.length ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: 16, fontWeight: '700', textAlign: alignRight },
  sub: { color: 'rgba(255,255,255,0.7)', fontSize: 13, writingDirection: 'ltr', textAlign: alignRight },
  actions: {
    flexDirection: 'row',
    marginTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.15)',
  },
  btn: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  btnText: { color: '#D8C8FF', fontSize: 15, fontWeight: '700' },
});
