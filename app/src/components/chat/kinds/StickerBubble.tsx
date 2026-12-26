import { useState } from 'react';
import { Image, Pressable } from 'react-native';
import type { ChatMessage } from '@/chat/engine';
import type { Sticker } from '@/chat/kinds';
import { useMediaUri } from '@/chat/media/useMediaUri';
import { PackSheet } from '@/stickers/PackSheet';
import { StickerView } from '@/stickers/StickerView';

const SIZE = 170;

/** A sticker on its own, without a bubble. Tap: its pack. */
export function StickerBubble({
  m,
  onLongPress,
  onMenu,
  onSend,
}: {
  m: ChatMessage;
  onLongPress: () => void;
  onMenu: () => void;
  /** Sends one from the opened pack. */
  onSend?: (s: Sticker) => void;
}) {
  const [pack, setPack] = useState<string | null>(null);
  const uri = useMediaUri(m.file ? m.local : undefined);
  return (
    <>
      <Pressable
        onPress={() => (m.sticker ? setPack(m.sticker.pack) : onMenu())}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel="ملصق"
      >
        {m.sticker ? (
          <StickerView s={m.sticker} size={SIZE} />
        ) : uri ? (
          <Image source={{ uri }} style={{ width: SIZE, height: SIZE }} resizeMode="contain" />
        ) : (
          <Image style={{ width: SIZE, height: SIZE }} />
        )}
      </Pressable>
      <PackSheet name={pack} onClose={() => setPack(null)} onSend={onSend} />
    </>
  );
}
