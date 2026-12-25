import { Image, StyleSheet, Text, View } from 'react-native';
import { useRemoteFile } from '@/api/useRemoteFile';
import type { Sticker } from '@/chat/kinds';
import { Animation } from './Animation';
import { Clip } from './Clip';

/** One sticker, whatever its kind; its emoji until it is here. `still`: doesn't move (lists). */
export function StickerView({ s, size, still }: { s: Sticker; size: number; still?: boolean }) {
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`ملصق ${s.emoji}`}>
      <View style={[StyleSheet.absoluteFill, styles.wait]}>
        <Text style={{ fontSize: size * 0.4, opacity: 0.25 }}>{s.emoji}</Text>
      </View>
      {s.kind === 'static' ? (
        <Picture s={s} size={size} />
      ) : s.kind === 'animated' ? (
        <Animation path={`/api/stickers/${s.id}/file`} name={`st-${s.id}.json`} size={size} still={still} />
      ) : (
        <Clip s={s} size={size} still={still} />
      )}
    </View>
  );
}

function Picture({ s, size }: { s: Sticker; size: number }) {
  const uri = useRemoteFile(`/api/stickers/${s.id}/file`, `st-${s.id}`);
  return uri ? <Image source={{ uri }} style={{ width: size, height: size }} resizeMode="contain" /> : null;
}

const styles = StyleSheet.create({ wait: { alignItems: 'center', justifyContent: 'center' } });
