import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { PhotoKind } from './photos';

/**
 * A profile photo (square) or cover (wide) from the system Photo Picker (no
 * storage permission), cropped by the picker and saved as a small JPEG.
 */
export async function pickProfileImage(kind: PhotoKind): Promise<string | null> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: kind === 'avatar' ? [1, 1] : [3, 1],
    quality: 1,
    exif: false,
  });
  const a = r.canceled ? null : r.assets[0];
  if (!a) return null;
  const max = kind === 'avatar' ? 720 : 1500;
  const resize = a.width >= a.height ? { width: Math.min(a.width, max) } : { height: Math.min(a.height, max) };
  const out = await ImageManipulator.manipulateAsync(a.uri, [{ resize }], {
    compress: 0.85,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return out.uri;
}
