import { Pressable, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Badge } from '@/api/endpoints';
import { notice } from '@/lib/confirm';
import { StickerView } from '@/stickers/StickerView';

/** Our own mark: a purple rosette with the paper plane. */
function KayfMark({ size }: { size: number }) {
  const side = size * 0.74;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {[0, 30, 60].map((turn) => (
        <View
          key={turn}
          style={[
            styles.petal,
            { width: side, height: side, borderRadius: size * 0.12, transform: [{ rotate: `${turn}deg` }] },
          ]}
        />
      ))}
      <Ionicons name="paper-plane" size={size * 0.46} color="#fff" />
    </View>
  );
}

/** «موثّق»: given by the administration only. Moves where there is one of it, not in lists. */
export function VerifiedBadge({ badge, size = 18, moving }: { badge?: Badge | null; size?: number; moving?: boolean }) {
  if (!badge) return null;
  const mark = badge.emoji ? (
    <StickerView s={badge.emoji} size={size * 1.15} still={!moving} />
  ) : (
    <KayfMark size={size} />
  );
  if (!moving) return <View accessibilityLabel="حساب موثّق">{mark}</View>;
  return (
    <Pressable
      onPress={() => notice('حساب موثّق', 'هذا الحساب موثّق من إدارة كيف.')}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="حساب موثّق"
    >
      {mark}
    </Pressable>
  );
}

/** A name with its badge right after it. */
export function VerifiedName({
  name,
  badge,
  style,
  size,
  moving,
  containerStyle,
}: {
  name: string;
  badge?: Badge | null;
  style?: StyleProp<TextStyle>;
  size?: number;
  moving?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
}) {
  if (!badge)
    return (
      <Text style={[style, containerStyle as StyleProp<TextStyle>]} numberOfLines={1}>
        {name}
      </Text>
    );
  return (
    <View style={[styles.row, containerStyle]}>
      <Text style={[style, styles.name]} numberOfLines={1}>
        {name}
      </Text>
      <VerifiedBadge badge={badge} size={size} moving={moving} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  name: { flexShrink: 1, flexGrow: 0, flexBasis: 'auto' },
  petal: { position: 'absolute', backgroundColor: '#7C4DFF' },
});
