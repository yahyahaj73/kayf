import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type { CallVideoProps } from './CallVideo';

/** One live picture of a call (browsers). The sound is played apart, so this is always muted. */
export function CallVideo({ stream, mirror, whole, style }: CallVideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream as unknown as MediaStream;
    void el.play().catch(() => undefined);
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return (
    <View style={style}>
      <video
        ref={ref}
        autoPlay
        muted
        playsInline
        style={{
          width: '100%',
          height: '100%',
          objectFit: whole ? 'contain' : 'cover',
          transform: mirror ? 'scaleX(-1)' : undefined,
        }}
      />
    </View>
  );
}
