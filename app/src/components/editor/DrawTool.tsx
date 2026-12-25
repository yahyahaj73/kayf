import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Stroke } from '@/editor/types';
import { ColorRow } from './ColorRow';

const WIDTHS = [4, 9, 18];

/** «رسم»: the pad over the stage. `stage` = where the picture is on the screen. */
export function DrawTool({
  stage,
  strokes,
  onLive,
  onStrokes,
  onDone,
}: {
  stage: { left: number; top: number };
  strokes: Stroke[];
  onLive: (s: Stroke | null) => void;
  onStrokes: (s: Stroke[]) => void;
  onDone: () => void;
}) {
  const [color, setColor] = useState('#EF4444');
  const [width, setWidth] = useState(9);
  const latest = useRef({ color, width, strokes, stage, onLive, onStrokes });
  latest.current = { color, width, strokes, stage, onLive, onStrokes };

  const pan = useMemo(() => {
    let points: number[] = [];
    const now = (): Stroke => ({ color: latest.current.color, width: latest.current.width, points: [...points] });
    const add = (px: number, py: number) => {
      const x = px - latest.current.stage.left;
      const y = py - latest.current.stage.top;
      const n = points.length;
      if (n && Math.hypot(points[n - 2]! - x, points[n - 1]! - y) < 2) return;
      points.push(x, y);
      latest.current.onLive(now());
    };
    const end = () => {
      if (points.length) latest.current.onStrokes([...latest.current.strokes, now()]);
      points = [];
      latest.current.onLive(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => add(e.nativeEvent.pageX, e.nativeEvent.pageY),
      onPanResponderMove: (e) => add(e.nativeEvent.pageX, e.nativeEvent.pageY),
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  }, []);

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={StyleSheet.absoluteFill} {...pan.panHandlers} accessibilityLabel="لوحة الرسم" />
      <SafeAreaView style={styles.root} pointerEvents="box-none">
        <View style={styles.top}>
          <Pressable onPress={onDone} hitSlop={10} accessibilityRole="button">
            <Text style={styles.done}>تم</Text>
          </Pressable>
          <Pressable
            onPress={() => onStrokes(strokes.slice(0, -1))}
            hitSlop={10}
            style={[styles.round, !strokes.length && { opacity: 0.4 }]}
            accessibilityLabel="تراجع"
          >
            <Ionicons name="arrow-undo" size={22} color="#fff" />
          </Pressable>
        </View>
        <View style={{ flex: 1 }} pointerEvents="none" />
        <View style={styles.widths}>
          {WIDTHS.map((w) => (
            <Pressable
              key={w}
              onPress={() => setWidth(w)}
              style={[styles.round, w === width && { borderColor: '#fff' }]}
              accessibilityLabel={`سماكة ${w}`}
            >
              <View style={{ width: w + 4, height: w + 4, borderRadius: w, backgroundColor: color }} />
            </Pressable>
          ))}
        </View>
        <ColorRow value={color} onPick={setColor} />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingBottom: 12 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16 },
  done: { color: '#fff', fontSize: 18, fontWeight: '800', textShadowColor: '#000', textShadowRadius: 4 },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  widths: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginBottom: 12 },
});
