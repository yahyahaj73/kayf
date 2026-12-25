import { StyleProp, ViewStyle } from 'react-native';
import { RTCView } from 'react-native-webrtc';
import type { RtcStream } from '@/calls/rtc-types';

export interface CallVideoProps {
  stream: RtcStream;
  /** My front camera, like a mirror. */
  mirror?: boolean;
  /** The small picture, drawn above the big one. */
  onTop?: boolean;
  /** Shared screens show whole; faces fill the space. */
  whole?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** One live picture of a call (phones). */
export function CallVideo({ stream, mirror, onTop, whole, style }: CallVideoProps) {
  const url = (stream as unknown as { toURL(): string }).toURL();
  return (
    <RTCView
      streamURL={url}
      objectFit={whole ? 'contain' : 'cover'}
      mirror={mirror}
      zOrder={onTop ? 1 : 0}
      style={style as object}
    />
  );
}
