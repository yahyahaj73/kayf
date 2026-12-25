import { Image, StyleSheet, Text } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { profileColor } from '@/profile/colors';
import { useProfilePhoto } from '@/profile/useProfilePhoto';
import { colors } from '@/theme';

/**
 * Profile photo when the person allows me to see it (`id` + `v`), otherwise
 * the first letter on their profile colour.
 */
export function Avatar({
  name,
  size = 48,
  id,
  v,
  color,
  uri,
}: {
  name: string;
  size?: number;
  id?: string;
  /** Photo version from the server (null = none / not allowed). */
  v?: number | null;
  color?: string | null;
  /** A local image (e.g. a photo being chosen) instead of the server one. */
  uri?: string | null;
}) {
  const photo = useProfilePhoto(id, 'avatar', v);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  const src = uri ?? photo;
  if (src) return <Image source={{ uri: src }} style={[shape, styles.photo]} accessibilityLabel={name} />;
  // Skip the Arabic definite article so "المالك" shows "م", not "ا".
  const base = name.trim().replace(/^ال(?=\S{2,})/, '');
  const letter = base.charAt(0).toUpperCase() || '?';
  const c = profileColor(color);
  return (
    <LinearGradient colors={c.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[shape, styles.wrap]}>
      <Text style={[styles.text, { fontSize: size * 0.42 }]}>{letter}</Text>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  photo: { backgroundColor: colors.surface },
  text: { color: '#fff', fontWeight: '700' },
});
