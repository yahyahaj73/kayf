import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Stroke } from '@/editor/types';
import { Strokes } from './Strokes';

/** «المقص»: trace around something in the photo; it becomes a sticker. */
export function CutTool({
  stage,
  busy,
  onCut,
  onClose,
}: {
  stage: { left: number; top: number; width: number; height: number };
  busy: boolean;
  /** x, y… as 0..1 of the stage. */
  onCut: (points: number[]) => void;
  onClose: () => void;
}) {
  const [line, setLine] = useState<Stroke | null>(null);
  const latest = useRef({ stage, onCut });
  latest.current = { stage, onCut };
  const pan = useMemo(() => {
    let points: number[] = [];
    const add = (px: number, py: number) => {
      const { stage: s } = latest.current;
      const x = Math.max(0, Math.min(s.width, px - s.left));
      const y = Math.max(0, Math.min(s.height, py - s.top));
      const n = points.length;
      if (n && Math.hypot(points[n - 2]! - x, points[n - 1]! - y) < 3) return;
      points.push(x, y);
      setLine({ color: '#FFFFFF', width: 4, points: [...points] });
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        points = [];
        add(e.nativeEvent.pageX, e.nativeEvent.pageY);
      },
      onPanResponderMove: (e) => add(e.nativeEvent.pageX, e.nativeEvent.pageY),
      onPanResponderRelease: () => {
        const { stage: s, onCut: cut } = latest.current;
        if (points.length >= 16) cut(points.map((v, i) => v / (i % 2 ? s.height : s.width)));
        else setLine(null);
      },
    });
  }, []);
  return (
    <View style={StyleSheet.absoluteFill}>
      <View
        style={[StyleSheet.absoluteFill, styles.dim]}
        {...(busy ? {} : pan.panHandlers)}
        accessibilityLabel="ارسم حول الشي"
      />
      <View style={{ position: 'absolute', ...stage, direction: 'ltr' }} pointerEvents="none">
        <Strokes done={[]} live={line} />
      </View>
      <SafeAreaView style={styles.root} pointerEvents="box-none">
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
          <Text style={styles.cancel}>إلغاء</Text>
        </Pressable>
        <Text style={styles.hint}>{busy ? 'جاري القص…' : 'ارسم بإصبعك حول الشي اللي تبيه ملصق'}</Text>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.25)' },
  root: { padding: 16, gap: 16, alignItems: 'flex-start' },
  cancel: { color: '#fff', fontSize: 18, fontWeight: '800', textShadowColor: '#000', textShadowRadius: 4, padding: 16 },
  hint: {
    alignSelf: 'center',
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 14,
    overflow: 'hidden',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
});
