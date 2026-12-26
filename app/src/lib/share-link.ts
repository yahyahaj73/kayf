import { Share } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { API_URL } from '@/config';

export const siteUrl = () => API_URL;

/** Keeps a picture in the app's cache, to show it and share it. */
export async function pictureUri(bytes: Uint8Array, name: string): Promise<string> {
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  await f.write(bytes);
  return f.uri;
}

/** The phone's share sheet: save it, send it or print it. */
export const sharePicture = (uri: string, _name: string) =>
  Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'رمز تحميل كيف' });

export async function shareText(text: string) {
  await Share.share({ message: text });
}
