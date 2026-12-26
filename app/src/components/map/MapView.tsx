import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@/theme';
import { GoogleMap } from '@modules/kayf-map';
import type { Point } from './geo';
import { OsmMap } from './OsmMap';

export interface Marker extends Point {
  key: string;
  /** Metres: a circle around it. */
  acc?: number;
  /** A letter in the pin (a live place); none = a plain pin. */
  letter?: string;
}

export interface MapProps {
  center: Point;
  zoom?: number;
  markers: Marker[];
  /** A picture of it, inside a message. */
  still?: boolean;
  /** Moves with `center` until the person drags it. */
  follow?: boolean;
}

/** Google drew nothing for this long (its key was refused, …): the other map. */
const PATIENCE_MS = 12_000;
/** Times in a row; after two, every map is ours until the app is closed (once may be the network). */
let refused = 0;

/** A map: Google's in the Android app, ours everywhere else. */
export function MapView(p: MapProps) {
  const [ours, setOurs] = useState(!GoogleMap || refused > 1);
  return ours ? (
    <OsmMap {...p} />
  ) : (
    <Google
      {...p}
      onNothing={() => {
        refused += 1;
        setOurs(true);
      }}
    />
  );
}

function Google({ center, zoom = 15, markers, still, follow, onNothing }: MapProps & { onNothing: () => void }) {
  const [drawn, setDrawn] = useState(false);
  const [moved, setMoved] = useState(false);
  const [satellite, setSatellite] = useState(false);
  const [back, setBack] = useState(0);
  useEffect(() => {
    // Only the big map decides: a message can be off the screen before it is drawn.
    if (drawn || still) return;
    const t = setTimeout(onNothing, PATIENCE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn, still]);
  const Map = GoogleMap!;
  return (
    <View style={styles.map} accessibilityLabel="خريطة">
      <Map
        style={StyleSheet.absoluteFill}
        still={!!still}
        center={[center.lat, center.lng]}
        zoom={zoom}
        follow={!!follow}
        satellite={satellite}
        back={back}
        markers={markers.map(({ lat, lng, acc, letter }) => ({ lat, lng, acc, letter }))}
        onDrawn={() => {
          refused = 0;
          setDrawn(true);
        }}
        onMoved={() => setMoved(true)}
      />
      {still ? null : (
        <View style={styles.tools}>
          <Pressable
            onPress={() => setSatellite(!satellite)}
            style={[styles.tool, satellite && { backgroundColor: colors.primary }]}
            accessibilityRole="button"
            accessibilityLabel={satellite ? 'خريطة عادية' : 'صور القمر الصناعي'}
          >
            <Ionicons name="layers-outline" size={23} color={colors.text} />
          </Pressable>
          {moved ? (
            <Pressable
              onPress={() => {
                setMoved(false);
                setBack((n) => n + 1);
              }}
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
  map: { flex: 1, overflow: 'hidden', backgroundColor: '#DDE3E0' },
  tools: { position: 'absolute', end: 12, top: 12, gap: 8 },
  tool: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
