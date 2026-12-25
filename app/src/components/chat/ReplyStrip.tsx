import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useChatEngine } from '@/chat/ChatProvider';
import { ReplyPreview, replyLine } from '@/chat/kinds';
import { alignRight, colors, spacing } from '@/theme';

const useName = (r: ReplyPreview) => {
  const engine = useChatEngine();
  return r.sender === engine?.userId ? 'أنت' : (engine?.friend(r.sender)?.name ?? '');
};

/** On top of an answer: whose words it answers (tap = go there). */
export function ReplyInBubble({
  r,
  onPress,
  onLongPress,
}: {
  r: ReplyPreview;
  onPress: () => void;
  onLongPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.quote}
      accessibilityRole="button"
      accessibilityLabel={`رد على: ${replyLine(r)}`}
    >
      <Text style={styles.who} numberOfLines={1}>
        {useName(r)}
      </Text>
      <Text style={styles.line} numberOfLines={1}>
        {replyLine(r)}
      </Text>
    </Pressable>
  );
}

/** Over the input bar while answering or editing; ✕ stops. */
export function ComposerStrip({
  title,
  text,
  icon,
  onClose,
}: {
  title: string;
  text: string;
  icon: 'arrow-undo' | 'pencil';
  onClose: () => void;
}) {
  return (
    <View style={styles.strip}>
      <Ionicons name={icon} size={22} color={colors.primaryLight} />
      <View style={styles.stripText}>
        <Text style={styles.stripTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.stripLine} numberOfLines={1}>
          {text}
        </Text>
      </View>
      <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="إلغاء">
        <Ionicons name="close" size={24} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

/** A line down the right side (browsers don't turn «start» around). */
const side = (width: number, color: string) =>
  Platform.OS === 'web'
    ? { borderRightWidth: width, borderRightColor: color }
    : { borderStartWidth: width, borderStartColor: color };

const styles = StyleSheet.create({
  quote: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 8,
    ...side(3, '#D8C8FF'),
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginBottom: 4,
    minWidth: 120,
  },
  who: { color: '#D8C8FF', fontSize: 13, fontWeight: '700', textAlign: alignRight },
  line: { color: 'rgba(255,255,255,0.8)', fontSize: 14, textAlign: alignRight },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
  stripText: {
    flex: 1,
    ...side(2, colors.primaryLight),
    paddingHorizontal: 8,
  },
  stripTitle: { color: colors.primaryLight, fontSize: 14, fontWeight: '700', textAlign: alignRight },
  stripLine: { color: colors.textMuted, fontSize: 14, textAlign: alignRight },
});
