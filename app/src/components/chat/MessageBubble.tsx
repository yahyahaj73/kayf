import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ChatMessage } from '@/chat/engine';
import { galleryText } from '@/chat/gallery';
import { clock } from '@/lib/time';
import { alignRight, colors, radius, spacing } from '@/theme';
import { AttachmentBody } from './AttachmentBody';
import { StatusTicks } from './StatusTicks';
import { CallLine } from './CallLine';

/** One message. Mine on the right in purple (RTL), theirs on the left. */
export function MessageBubble({ m, onLongPress }: { m: ChatMessage; onLongPress: (m: ChatMessage) => void }) {
  if (m.kind === 'system') return <Text style={styles.system}>{m.text}</Text>;
  if (m.kind === 'call' && m.call) return <CallLine m={m} onLongPress={onLongPress} />;
  const deleted = m.deleted;
  // Like Snapchat: the friend is told when it came from the gallery.
  const fromGallery =
    !m.mine && !deleted && m.file?.fromGallery && !m.file.once && (m.file.kind === 'image' || m.file.kind === 'video');
  return (
    <Pressable onLongPress={() => onLongPress(m)} style={[styles.bubble, m.mine ? styles.mine : styles.theirs]}>
      {m.forwarded && !deleted ? (
        <View style={styles.fwd}>
          <Ionicons name="arrow-redo" size={13} color={styles.fwdText.color} />
          {m.fwdName ? (
            <Text
              style={[styles.fwdText, m.fwdUsername ? styles.fwdLink : null]}
              onPress={m.fwdUsername ? () => router.push(`/search?u=${encodeURIComponent(m.fwdUsername!)}`) : undefined}
              suppressHighlighting
            >
              مُحوَّلة من: {m.fwdName}
            </Text>
          ) : (
            <Text style={styles.fwdText}>مُحوَّلة</Text>
          )}
        </View>
      ) : null}
      {m.storyReply && !deleted ? (
        <View style={styles.fwd}>
          <Ionicons name="albums-outline" size={13} color={styles.fwdText.color} />
          <Text style={styles.fwdText}>{m.mine ? 'ردّ على قصته' : 'ردّ على قصتك'}</Text>
        </View>
      ) : null}
      {deleted ? (
        <Text style={[styles.text, styles.deleted]}>{m.mine ? 'حذفت هذه الرسالة' : 'تم حذف هذه الرسالة'}</Text>
      ) : m.kind === 'file' && m.file ? (
        <AttachmentBody m={m} onLongPress={() => onLongPress(m)} />
      ) : (
        <Text style={styles.text}>{m.text}</Text>
      )}
      <View style={styles.meta}>
        <Text style={styles.time}>
          {clock(m.at)}
          {fromGallery ? ` · ${galleryText(m.file!.kind)}` : ''}
        </Text>
        {m.mine && m.status ? <StatusTicks status={m.status} /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  system: { color: colors.warning, fontSize: 12, textAlign: 'center', marginVertical: spacing.xs },
  bubble: { maxWidth: '82%', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.md },
  // RTL: "flex-start" is the right side.
  mine: { alignSelf: 'flex-start', backgroundColor: colors.primaryDark, borderBottomStartRadius: 4 },
  theirs: { alignSelf: 'flex-end', backgroundColor: colors.surfaceRaised, borderBottomEndRadius: 4 },
  text: { color: colors.text, fontSize: 16, lineHeight: 23, textAlign: alignRight, writingDirection: 'auto' },
  deleted: { fontStyle: 'italic', color: colors.textMuted },
  // «مُحوَّلة» (forwarded); the first writer's name / link only when their privacy allows.
  fwd: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 },
  fwdText: { color: 'rgba(255,255,255,0.65)', fontSize: 12, fontStyle: 'italic' },
  fwdLink: { textDecorationLine: 'underline', fontWeight: '600' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end', marginTop: 2 },
  time: { color: 'rgba(255,255,255,0.6)', fontSize: 11 },
});
