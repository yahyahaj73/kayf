import * as Sharing from 'expo-sharing';

/** Opens a received file with another app (Android share sheet; nothing is copied to shared storage). */
export async function openFile(uri: string, mime: string, _name: string) {
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: mime });
}
