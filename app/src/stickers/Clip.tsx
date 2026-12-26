import { Image } from 'react-native';
import { useRemoteFile } from '@/api/useRemoteFile';
import type { Drawn } from './StickerView';

/**
 * A video sticker on phones: its still picture. (Android's player has no
 * transparency for these clips: they would play on a black square.)
 */
export function Clip({ s, size, onReady }: { s: Drawn; size: number; still?: boolean; onReady: () => void }) {
  const uri = useRemoteFile(`/api/stickers/${s.id}/file?still=1`, `st-${s.id}-still`);
  return uri ? (
    <Image source={{ uri }} onLoad={onReady} style={{ width: size, height: size }} resizeMode="contain" />
  ) : null;
}
