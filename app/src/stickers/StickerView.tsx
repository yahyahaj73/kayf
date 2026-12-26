import { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { remoteFile } from '@/api/remote-file';
import { useRemoteFile } from '@/api/useRemoteFile';
import type { Sticker } from '@/chat/kinds';
import { colors } from '@/theme';
import { Animation } from './Animation';
import { Clip } from './Clip';

/** What drawing one needs. */
export type Drawn = Pick<Sticker, 'id' | 'emoji' | 'kind' | 'tint'>;

/** One sticker or emoji, whatever its kind; its plain form until it is here. `still`: doesn't move (lists). */
export function StickerView({ s, size, still }: { s: Drawn; size: number; still?: boolean }) {
  const [drawn, setDrawn] = useState(false);
  const ready = useCallback(() => setDrawn(true), []);
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={`ملصق ${s.emoji}`}>
      {drawn ? null : (
        <View style={[StyleSheet.absoluteFill, styles.wait]}>
          <Text style={{ fontSize: size * 0.5, opacity: 0.25 }}>{s.emoji}</Text>
        </View>
      )}
      {s.kind === 'static' ? (
        <Picture s={s} size={size} onReady={ready} />
      ) : s.kind === 'animated' ? (
        still ? (
          <StillAnimation s={s} size={size} onReady={ready} />
        ) : (
          <Moving s={s} size={size} onReady={ready} />
        )
      ) : (
        <Clip s={s} size={size} still={still} onReady={ready} />
      )}
    </View>
  );
}

type Part = { s: Drawn; size: number; onReady: () => void };

const Moving = ({ s, size, onReady, still }: Part & { still?: boolean }) => (
  <Animation
    path={`/api/stickers/${s.id}/file`}
    name={`st-${s.id}.json`}
    size={size}
    still={still}
    tint={s.tint}
    onReady={onReady}
  />
);

/** In lists: its small picture (light); one frame of the animation when it has none. */
function StillAnimation({ s, size, onReady }: Part) {
  const [uri, setUri] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void remoteFile(`/api/stickers/${s.id}/file?still=1`, `st-${s.id}-still`).then((u) => live && setUri(u));
    return () => {
      live = false;
    };
  }, [s.id]);
  if (uri === undefined) return null;
  return uri ? (
    <Shown uri={uri} s={s} size={size} onReady={onReady} />
  ) : (
    <Moving s={s} size={size} onReady={onReady} still />
  );
}

function Picture({ s, size, onReady }: Part) {
  const uri = useRemoteFile(`/api/stickers/${s.id}/file`, `st-${s.id}`);
  return uri ? <Shown uri={uri} s={s} size={size} onReady={onReady} /> : null;
}

const Shown = ({ uri, s, size, onReady }: Part & { uri: string }) => (
  <Image
    source={{ uri }}
    onLoad={onReady}
    style={{ width: size, height: size }}
    resizeMode="contain"
    tintColor={s.tint ? colors.text : undefined}
  />
);

const styles = StyleSheet.create({ wait: { alignItems: 'center', justifyContent: 'center' } });
