import { useMemo, useRef, useState } from 'react';
import { Image, PanResponder, StyleSheet, Text, View } from 'react-native';
import { Layer, onColor } from '@/editor/types';

type Touches = readonly { pageX: number; pageY: number }[];
const dist = (t: Touches) => Math.hypot(t[0]!.pageX - t[1]!.pageX, t[0]!.pageY - t[1]!.pageY);
const angle = (t: Touches) => Math.atan2(t[1]!.pageY - t[0]!.pageY, t[1]!.pageX - t[0]!.pageX);

/** One text / sticker: drag with a finger, resize and turn with two, tap to edit. */
export function LayerView({
  layer,
  onChange,
  onTap,
  onDrag,
}: {
  layer: Layer;
  onChange: (l: Layer) => void;
  onTap: () => void;
  /** Where the finger is while dragging (page y), null when let go. */
  onDrag: (y: number | null, done?: boolean) => void;
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const latest = useRef({ layer, onChange, onTap, onDrag });
  latest.current = { layer, onChange, onTap, onDrag };

  const pan = useMemo(() => {
    let from = latest.current.layer;
    let two: { d: number; a: number; scale: number; rot: number } | null = null;
    let base = { dx: 0, dy: 0 };
    let moved = false;
    let lastY = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from = latest.current.layer;
        two = null;
        base = { dx: 0, dy: 0 };
        moved = false;
      },
      onPanResponderMove: (e, g) => {
        const t = e.nativeEvent.touches as unknown as Touches;
        const l = latest.current;
        if (Math.abs(g.dx) + Math.abs(g.dy) > 6 || t.length > 1) moved = true;
        if (!moved) return;
        let { scale, rot } = l.layer;
        if (t.length >= 2) {
          if (!two) two = { d: dist(t), a: angle(t), scale, rot };
          scale = Math.max(0.3, Math.min(8, two.scale * (dist(t) / Math.max(1, two.d))));
          rot = two.rot + (angle(t) - two.a);
        } else if (two) {
          // One finger left: go on from here without jumping.
          two = null;
          from = l.layer;
          base = { dx: g.dx, dy: g.dy };
        }
        lastY = t[0]?.pageY ?? lastY;
        l.onChange({ ...l.layer, x: from.x + g.dx - base.dx, y: from.y + g.dy - base.dy, scale, rot });
        l.onDrag(lastY);
      },
      onPanResponderRelease: () => {
        if (moved) latest.current.onDrag(lastY, true);
        else latest.current.onTap();
      },
      onPanResponderTerminate: () => latest.current.onDrag(null),
    });
  }, []);

  return (
    <View
      {...pan.panHandlers}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={[
        styles.wrap,
        {
          opacity: size.w ? 1 : 0,
          transform: [
            { translateX: layer.x - size.w / 2 },
            { translateY: layer.y - size.h / 2 },
            { rotate: `${layer.rot}rad` },
            { scale: layer.scale },
          ],
        },
      ]}
      accessibilityLabel={layer.type === 'image' ? 'ملصق' : layer.text}
    >
      {layer.type === 'text' ? (
        <Text
          style={[
            styles.text,
            layer.look === 'plain' && { color: layer.color, ...styles.shadow },
            layer.look === 'box' && { color: onColor(layer.color), backgroundColor: layer.color },
            layer.look === 'soft' && { color: layer.color, backgroundColor: 'rgba(0,0,0,0.45)' },
          ]}
        >
          {layer.text}
        </Text>
      ) : layer.type === 'emoji' ? (
        <Text style={styles.emoji}>{layer.text}</Text>
      ) : (
        <Image source={{ uri: layer.uri }} style={{ width: layer.w, height: layer.h }} resizeMode="contain" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, top: 0, maxWidth: '92%' },
  text: {
    fontSize: 30,
    lineHeight: 42,
    fontWeight: '800',
    textAlign: 'center',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 10,
    overflow: 'hidden',
  },
  shadow: { textShadowColor: 'rgba(0,0,0,0.55)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  emoji: { fontSize: 72, lineHeight: 90 },
});
