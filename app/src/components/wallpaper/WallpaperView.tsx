import { useEffect, useState } from 'react';
import { Image, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useChatEngine } from '@/chat/ChatProvider';
import type { Wallpaper } from '@/chat/engine';
import { designOf } from './designs';

const TILE = 64;

/** Draws a wallpaper behind a chat (absolute fill). Null = nothing. */
export function WallpaperView({ wallpaper }: { wallpaper: Wallpaper | null }) {
  const engine = useChatEngine();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [photo, setPhoto] = useState<string | null>(null);
  const photoId = wallpaper?.kind === 'photo' ? wallpaper.id : null;

  useEffect(() => {
    if (!photoId || !engine?.wallpapers) return setPhoto(null);
    let live = true;
    void engine.wallpapers.photoUri(photoId).then((u) => live && setPhoto(u));
    return () => {
      live = false;
    };
  }, [photoId, engine]);

  if (!wallpaper) return null;
  const onLayout = (e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  if (wallpaper.kind === 'photo') {
    return (
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {photo && <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" />}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${wallpaper.dim})` }]} />
      </View>
    );
  }
  const colors = wallpaper.kind === 'gradient' ? wallpaper.colors : designOf(wallpaper.key).colors;
  const icon = wallpaper.kind === 'design' ? designOf(wallpaper.key).icon : null;
  const cols = Math.ceil(size.w / TILE) + 1;
  const rows = Math.ceil(size.h / TILE) + 1;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={onLayout}>
      <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {icon &&
        Array.from({ length: rows }).map((_, r) => (
          <View key={r} style={[styles.row, { top: r * TILE, left: r % 2 ? -TILE / 2 : 0 }]}>
            {Array.from({ length: cols }).map((__, c) => (
              <View key={c} style={styles.tile}>
                <Ionicons
                  name={icon}
                  size={22}
                  color="rgba(255,255,255,0.07)"
                  style={{ transform: [{ rotate: `${((r * 7 + c * 13) % 5) * 12 - 24}deg` }] }}
                />
              </View>
            ))}
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', flexDirection: 'row' },
  tile: { width: TILE, height: TILE, alignItems: 'center', justifyContent: 'center' },
});
