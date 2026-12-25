import { useRemoteFile } from '@/api/useRemoteFile';
import type { Sticker } from '@/chat/kinds';

/** A video sticker in the browser. */
export function Clip({ s, size, still, onReady }: { s: Sticker; size: number; still?: boolean; onReady: () => void }) {
  const uri = useRemoteFile(
    `/api/stickers/${s.id}/file${still ? '?still=1' : ''}`,
    `st-${s.id}${still ? '-still' : ''}`,
  );
  if (!uri) return null;
  const style = { width: size, height: size, objectFit: 'contain' as const };
  return still ? (
    <img src={uri} onLoad={onReady} style={style} alt="" />
  ) : (
    <video src={uri} onLoadedData={onReady} style={style} autoPlay loop muted playsInline />
  );
}
