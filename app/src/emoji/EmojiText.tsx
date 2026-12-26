import { StyleProp, StyleSheet, Text, TextStyle, View } from 'react-native';
import { StickerView } from '@/stickers/StickerView';
import { onlyEmoji, pieces, TextEmoji } from './entities';

/** More than this in one message: they stand still (a phone can't move them all). */
const MOVING = 12;
const BIG = [0, 72, 56, 46] as const;

/** A message's words with «الإيموجي المميز» between them; one to three emoji alone are big. */
export function EmojiText({
  text,
  emojis,
  style,
  size = 23,
}: {
  text: string;
  emojis?: TextEmoji[];
  style?: StyleProp<TextStyle>;
  /** Of an emoji between words. */
  size?: number;
}) {
  const alone = onlyEmoji(text);
  if (!emojis?.length) return <Text style={[style, alone ? styles.big[alone] : null]}>{text}</Text>;
  const parts = pieces(text, emojis);
  const still = emojis.length > MOVING;
  const plain = (e: TextEmoji) => text.slice(e.o, e.o + e.l);
  if (alone)
    return (
      <View style={styles.row} accessible accessibilityLabel={text}>
        {parts.map((p, i) =>
          typeof p === 'string' ? (
            p.trim() ? (
              <Text key={i} style={styles.big[alone]}>
                {p.trim()}
              </Text>
            ) : null
          ) : (
            <StickerView key={i} s={{ ...p, emoji: plain(p) }} size={BIG[alone]} />
          ),
        )}
      </View>
    );
  return (
    <Text style={style} accessibilityLabel={text}>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <View key={i} style={{ width: size + 2, height: size, transform: [{ translateY: size * 0.2 }] }}>
            <StickerView s={{ ...p, emoji: plain(p) }} size={size} still={still} />
          </View>
        ),
      )}
    </Text>
  );
}

const styles = {
  ...StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 4 } }),
  big: [
    null,
    { fontSize: 56, lineHeight: 72 },
    { fontSize: 44, lineHeight: 58 },
    { fontSize: 36, lineHeight: 48 },
  ] as const,
};
