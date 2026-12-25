import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRemoteFile } from '@/api/useRemoteFile';
import { colors } from '@/theme';
import { MAX_ZOOM, metres, MIN_ZOOM, Point, project, TILE, unproject } from './geo';

export interface Marker extends Point {
  key: string;
  /** Metres: a circle around it. */
  acc?: number;
  /** A letter in the pin (a live place); none = a plain pin. */
  letter?: string;
}

function Tile({ z, x, y, left, top }: { z: number; x: number; y: number; left: number; top: number }) {
  const uri = useRemoteFile(`/api/map/${z}/${x}/${y}`, `map-${z}-${x}-${y}`);
  return (
    <View style={[styles.tile, { left, top }]}>
      {uri ? <Image source={{ uri }} style={{ width: TILE + 1, height: TILE + 1 }} /> : null}
    </View>
  );
}

/** A map (© OpenStreetMap, through our server). `still`: a picture of it, inside a message. */
export function MapView({
  center,
  zoom: startZoom = 15,
  markers,
  still,
  follow,
}: {
  center: Point;
  zoom?: number;
  markers: Marker[];
  still?: boolean;
  /** Moves with `center` until the person drags it. */
  follow?: boolean;
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<{ at: Point; zoom: number; moved: boolean }>({
    at: center,
    zoom: startZoom,
    moved: false,
  });
  const ref = useRef(view);
  ref.current = view;

  useEffect(() => {
    if (still || (follow && !ref.current.moved)) setView((v) => ({ ...v, at: center }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center.lat, center.lng, still, follow]);

  const zoomBy = (n: number) => setView((v) => ({ ...v, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom + n)) }));

  const pan = useMemo(() => {
    let from = { x: 0, y: 0 };
    let spread = 0;
    let fingers = 1;
    const reach = (t: readonly { pageX: number; pageY: number }[]) =>
      t.length < 2 ? 0 : Math.hypot(t[0]!.pageX - t[1]!.pageX, t[0]!.pageY - t[1]!.pageY);
    let base = { dx: 0, dy: 0 };
    const start = (g: { dx: number; dy: number }) => {
      from = project(ref.current.at, ref.current.zoom);
      base = { dx: g.dx, dy: g.dy };
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.hypot(g.dx, g.dy) > 3 || g.numberActiveTouches > 1,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e, g) => {
        fingers = g.numberActiveTouches;
        spread = reach(e.nativeEvent.touches);
        start(g);
      },
      onPanResponderMove: (e, g) => {
        const n = g.numberActiveTouches || 1;
        if (n !== fingers) {
          // A finger came or left: go on from here.
          fingers = n;
          spread = reach(e.nativeEvent.touches);
          return start(g);
        }
        if (n > 1) {
          const now = reach(e.nativeEvent.touches);
          const step = spread ? Math.round(Math.log2(now / spread)) : 0;
          if (step) {
            zoomBy(step);
            spread = now;
          }
          return;
        }
        const { zoom } = ref.current;
        setView({ at: unproject(from.x - (g.dx - base.dx), from.y - (g.dy - base.dy), zoom), zoom, moved: true });
      },
    });
  }, []);

  const c = project(view.at, view.zoom);
  const left = c.x - box.w / 2;
  const top = c.y - box.h / 2;
  const count = 2 ** view.zoom;
  const tiles = [];
  if (box.w)
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + box.h) / TILE); y += 1)
      for (let x = Math.floor(left / TILE); x <= Math.floor((left + box.w) / TILE); x += 1)
        if (y >= 0 && y < count)
          tiles.push(
            <Tile
              key={`${view.zoom}/${x}/${y}`}
              z={view.zoom}
              x={((x % count) + count) % count}
              y={y}
              left={Math.round(x * TILE - left)}
              top={Math.round(y * TILE - top)}
            />,
          );

  return (
    <View
      style={styles.map}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      accessibilityLabel="خريطة"
    >
      <View style={styles.sheet} {...(still ? {} : pan.panHandlers)}>
        {tiles}
        {markers.map((m) => {
          const p = project(m, view.zoom);
          const r = m.acc ? Math.min(400, metres(m.acc, m.lat, view.zoom)) : 0;
          return (
            <View key={m.key} style={[styles.at, { left: p.x - left, top: p.y - top }]} pointerEvents="none">
              {r > 14 ? (
                <View style={[styles.around, { width: r * 2, height: r * 2, borderRadius: r, left: -r, top: -r }]} />
              ) : null}
              {m.letter ? (
                <View style={styles.person}>
                  <Text style={styles.letter}>{m.letter}</Text>
                </View>
              ) : (
                <Ionicons name="location" size={40} color="#E53935" style={styles.pin} />
              )}
            </View>
          );
        })}
      </View>
      <Text style={styles.by}>© OpenStreetMap</Text>
      {still ? null : (
        <View style={styles.tools}>
          {(['add', 'remove'] as const).map((i) => (
            <Pressable
              key={i}
              onPress={() => zoomBy(i === 'add' ? 1 : -1)}
              style={styles.tool}
              accessibilityRole="button"
              accessibilityLabel={i === 'add' ? 'تقريب' : 'تبعيد'}
            >
              <Ionicons name={i} size={24} color={colors.text} />
            </Pressable>
          ))}
          {view.moved ? (
            <Pressable
              onPress={() => setView((v) => ({ ...v, at: center, moved: false }))}
              style={styles.tool}
              accessibilityRole="button"
              accessibilityLabel="الرجوع للموقع"
            >
              <Ionicons name="locate" size={22} color={colors.primaryLight} />
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Always laid out left to right: positions are the map's.
  map: { flex: 1, overflow: 'hidden', backgroundColor: '#DDE3E0', direction: 'ltr' },
  sheet: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  tile: { position: 'absolute', width: TILE, height: TILE },
  at: { position: 'absolute', width: 0, height: 0 },
  around: {
    position: 'absolute',
    backgroundColor: 'rgba(124,77,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(124,77,255,0.5)',
  },
  pin: { position: 'absolute', left: -20, top: -38 },
  person: {
    position: 'absolute',
    left: -19,
    top: -19,
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 3,
    borderColor: '#fff',
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: { color: '#fff', fontSize: 16, fontWeight: '800' },
  by: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    fontSize: 9,
    color: '#333',
    backgroundColor: 'rgba(255,255,255,0.75)',
    paddingHorizontal: 4,
  },
  tools: { position: 'absolute', right: 12, top: 12, gap: 8 },
  tool: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
