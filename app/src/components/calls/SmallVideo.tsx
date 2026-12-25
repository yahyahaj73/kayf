import { useRef } from 'react';
import { Animated, PanResponder, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RtcStream } from '@/calls/rtc-types';
import { CallVideo } from './CallVideo';

const W = 108;
const H = 160;
const EDGE = 14;

/** The small picture of a video call: drag it anywhere, it settles at the nearest corner. Tap = swap. */
export function SmallVideo({ stream, mirror, onPress }: { stream: RtcStream; mirror: boolean; onPress: () => void }) {
  const win = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Kept in a ref: the pan handlers are created once.
  const area = useRef({ right: 0, top: 0, bottom: 0 });
  area.current = {
    right: win.width - W - EDGE,
    top: insets.top + 112, // below the 4 emoji
    bottom: win.height - H - insets.bottom - 150,
  };
  const press = useRef(onPress);
  press.current = onPress;
  const at = useRef({ x: area.current.right, y: area.current.top });
  const pos = useRef(new Animated.ValueXY(at.current)).current;
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, g) => pos.setValue({ x: at.current.x + g.dx, y: at.current.y + g.dy }),
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6) press.current();
        const { right, top, bottom } = area.current;
        const x = at.current.x + g.dx > right / 2 ? right : EDGE;
        const y = at.current.y + g.dy > (top + bottom) / 2 ? bottom : top;
        at.current = { x, y };
        Animated.spring(pos, { toValue: at.current, useNativeDriver: false, bounciness: 4 }).start();
      },
    }),
  ).current;
  return (
    // ltr: the app is right-to-left, and there `left` would mean the right edge.
    <View style={styles.area} pointerEvents="box-none">
      <Animated.View
        style={[styles.box, { transform: pos.getTranslateTransform() }]}
        {...pan.panHandlers}
        accessible
        accessibilityLabel="الصورة الصغيرة، اضغط للتبديل"
      >
        <CallVideo stream={stream} mirror={mirror} onTop style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { ...StyleSheet.absoluteFill, direction: 'ltr', zIndex: 5 },
  box: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: W,
    height: H,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#222',
  },
});
