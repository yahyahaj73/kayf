import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImageManipulator from 'expo-image-manipulator';
import { SafeAreaView } from 'react-native-safe-area-context';

type Box = { x: number; y: number; w: number; h: number };
const MIN = 60;
type Grip = 'move' | 'tl' | 'tr' | 'bl' | 'br';

/** «قص وتدوير» on the full-size photo. */
export function CropTool({
  uri,
  onDone,
  onClose,
}: {
  uri: string;
  onDone: (r: { uri: string; width: number; height: number }) => void;
  onClose: () => void;
}) {
  const [img, setImg] = useState<{ w: number; h: number } | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [turns, setTurns] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    Image.getSize(
      uri,
      (w, h) => setImg({ w, h }),
      () => setError(true),
    );
  }, [uri]);

  // The turned photo, fitted in the area.
  const odd = turns % 2 !== 0;
  const pw = img ? (odd ? img.h : img.w) : 1;
  const ph = img ? (odd ? img.w : img.h) : 1;
  const k = img && area.w ? Math.min(area.w / pw, area.h / ph) : 0;
  const shown = { w: pw * k, h: ph * k, x: (area.w - pw * k) / 2, y: (area.h - ph * k) / 2 };
  useEffect(() => {
    if (k) setBox({ x: 0, y: 0, w: pw * k, h: ph * k });
  }, [k, pw, ph]);

  const latest = useRef({ box, shown });
  latest.current = { box, shown };
  const grips = useMemo(() => {
    const make = (grip: Grip) => {
      let from: Box = { x: 0, y: 0, w: 0, h: 0 };
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          if (latest.current.box) from = latest.current.box;
        },
        onPanResponderMove: (_, g) => {
          const { w, h } = latest.current.shown;
          let { x, y } = from;
          let r = from.x + from.w;
          let b = from.y + from.h;
          if (grip === 'move') {
            x = Math.max(0, Math.min(w - from.w, from.x + g.dx));
            y = Math.max(0, Math.min(h - from.h, from.y + g.dy));
            return setBox({ x, y, w: from.w, h: from.h });
          }
          if (grip === 'tl' || grip === 'bl') x = Math.max(0, Math.min(r - MIN, from.x + g.dx));
          else r = Math.min(w, Math.max(x + MIN, r + g.dx));
          if (grip === 'tl' || grip === 'tr') y = Math.max(0, Math.min(b - MIN, from.y + g.dy));
          else b = Math.min(h, Math.max(y + MIN, b + g.dy));
          setBox({ x, y, w: r - x, h: b - y });
        },
      });
    };
    return { move: make('move'), tl: make('tl'), tr: make('tr'), bl: make('bl'), br: make('br') };
  }, []);

  async function save() {
    if (!box || !k) return;
    const whole = box.w > shown.w - 2 && box.h > shown.h - 2;
    if (!turns && whole) return onClose();
    setBusy(true);
    setError(false);
    try {
      const actions: ImageManipulator.Action[] = [];
      if (turns) actions.push({ rotate: turns * 90 });
      if (!whole) {
        const originX = Math.round(box.x / k);
        const originY = Math.round(box.y / k);
        actions.push({
          crop: {
            originX,
            originY,
            width: Math.min(pw - originX, Math.round(box.w / k)),
            height: Math.min(ph - originY, Math.round(box.h / k)),
          },
        });
      }
      const r = await ImageManipulator.manipulateAsync(uri, actions, {
        compress: 0.95,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      onDone({ uri: r.uri, width: r.width, height: r.height });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.top}>
        <Pressable onPress={onClose} hitSlop={10} disabled={busy}>
          <Text style={styles.text}>إلغاء</Text>
        </Pressable>
        <Pressable onPress={() => void save()} hitSlop={10} disabled={busy || !box}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.text}>تم</Text>}
        </Pressable>
      </View>
      <View
        style={styles.area}
        onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        {img && k ? (
          <View style={{ position: 'absolute', left: shown.x, top: shown.y, width: shown.w, height: shown.h }}>
            <Image
              source={{ uri }}
              resizeMethod="resize"
              fadeDuration={0}
              style={{
                position: 'absolute',
                width: img.w * k,
                height: img.h * k,
                left: (shown.w - img.w * k) / 2,
                top: (shown.h - img.h * k) / 2,
                transform: [{ rotate: `${turns * 90}deg` }],
              }}
            />
            {box ? (
              <>
                <View style={[styles.shade, { left: 0, right: 0, top: 0, height: box.y }]} />
                <View style={[styles.shade, { left: 0, right: 0, top: box.y + box.h, bottom: 0 }]} />
                <View style={[styles.shade, { left: 0, width: box.x, top: box.y, height: box.h }]} />
                <View style={[styles.shade, { left: box.x + box.w, right: 0, top: box.y, height: box.h }]} />
                <View
                  {...grips.move.panHandlers}
                  style={[styles.box, { left: box.x, top: box.y, width: box.w, height: box.h }]}
                  accessibilityLabel="إطار القص"
                />
                {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
                  <View
                    key={c}
                    {...grips[c].panHandlers}
                    style={[
                      styles.grip,
                      { left: box.x + (c[1] === 'l' ? 0 : box.w) - 22, top: box.y + (c[0] === 't' ? 0 : box.h) - 22 },
                    ]}
                    accessibilityLabel={`زاوية ${c}`}
                  >
                    <View style={styles.gripDot} />
                  </View>
                ))}
              </>
            ) : null}
          </View>
        ) : null}
      </View>
      {error ? <Text style={styles.error}>تعذّر القص، حاول مرة ثانية</Text> : null}
      <Pressable
        onPress={() => setTurns((turns + 1) % 4)}
        style={styles.turn}
        disabled={busy}
        accessibilityLabel="تدوير"
      >
        <Ionicons name="refresh" size={24} color="#fff" />
        <Text style={styles.turnText}>تدوير</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  top: { flexDirection: 'row', justifyContent: 'space-between', padding: 16 },
  text: { color: '#fff', fontSize: 18, fontWeight: '800' },
  area: { flex: 1, margin: 24, direction: 'ltr' },
  shade: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.6)' },
  box: { position: 'absolute', borderWidth: 2, borderColor: '#fff' },
  grip: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  gripDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#fff' },
  error: { color: '#fff', textAlign: 'center' },
  turn: { alignSelf: 'center', alignItems: 'center', padding: 16, gap: 4 },
  turnText: { color: '#fff', fontSize: 13 },
});
