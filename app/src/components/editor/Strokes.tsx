import { StyleSheet } from 'react-native';
import { requireNativeView } from 'expo';
import { Stroke, strokesText } from '@/editor/types';

const Native = requireNativeView<{ done: string; live: string; style: object; pointerEvents: 'none' }>('KayfMedia');

/** The drawing (native: stays sharp on a full-size photo). */
export function Strokes({ done, live }: { done: Stroke[]; live: Stroke | null }) {
  return (
    <Native
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      done={strokesText(done)}
      live={live ? strokesText([live]) : ''}
    />
  );
}
