import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Conversation } from '@/chat/engine';
import { Avatar } from '@/components/Avatar';
import { VerifiedName } from '@/components/VerifiedName';
import { SavedAvatar } from '@/components/SavedAvatar';
import { timeLabel } from '@/lib/time';
import { colors, radius, spacing } from '@/theme';
import { StatusTicks } from './StatusTicks';

/** One chat in the list (long-press selects it, like Telegram). */
export function ChatRow({
  chat,
  selected,
  onPress,
  onLongPress,
}: {
  chat: Conversation;
  selected: boolean;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const quiet = chat.muted || chat.archived;
  return (
    <Pressable
      style={({ pressed }) => [styles.row, selected && styles.selected, pressed && { opacity: 0.8 }]}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={`محادثة ${chat.name}`}
      accessibilityState={{ selected }}
    >
      <View>
        {chat.saved ? (
          <SavedAvatar size={52} />
        ) : (
          <Avatar name={chat.name} size={52} id={chat.peer} v={chat.avatarV} color={chat.color} />
        )}
        {selected ? (
          <View style={styles.check}>
            <Ionicons name="checkmark" size={14} color="#fff" />
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.line}>
          <View style={styles.preview}>
            <VerifiedName name={chat.name} badge={chat.badge} style={styles.name} />
            {chat.locked ? <Ionicons name="lock-closed" size={14} color={colors.textFaint} /> : null}
            {chat.muted ? <Ionicons name="notifications-off" size={14} color={colors.textFaint} /> : null}
          </View>
          <Text style={[styles.time, chat.unread > 0 && !quiet && { color: colors.primaryLight }]}>
            {chat.lastAt ? timeLabel(chat.lastAt) : ''}
          </Text>
        </View>
        <View style={styles.line}>
          <View style={styles.preview}>
            {chat.lastMine && chat.lastStatus ? <StatusTicks status={chat.lastStatus} size={16} /> : null}
            <Text style={styles.last} numberOfLines={1}>
              {chat.lastText}
            </Text>
          </View>
          {chat.unread > 0 ? (
            <View
              style={[styles.unread, quiet && { backgroundColor: colors.textFaint }]}
              accessibilityLabel={chat.markedUnread ? 'غير مقروءة' : undefined}
            >
              {/* «تحديد كغير مقروءة» is a dot, real messages are a number. */}
              {chat.markedUnread && chat.unread === 1 ? null : <Text style={styles.unreadText}>{chat.unread}</Text>}
            </View>
          ) : chat.pinnedAt ? (
            <Ionicons name="pin" size={16} color={colors.textFaint} accessibilityLabel="مثبتة" />
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  selected: { backgroundColor: colors.surfaceRaised },
  check: {
    position: 'absolute',
    bottom: -2,
    end: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.background,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  name: { color: colors.text, fontSize: 16, fontWeight: '700', flexShrink: 1 },
  time: { color: colors.textFaint, fontSize: 12 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 4, flex: 1 },
  last: { color: colors.textMuted, fontSize: 14, flexShrink: 1 },
  unread: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  unreadText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});
