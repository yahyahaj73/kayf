import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

interface KayfFiltersNative {
  /** Applies a 4x5 colour matrix to a photo in the app cache; returns a new JPEG. */
  apply(uri: string, matrix: number[], maxSide: number): Promise<{ uri: string; width: number; height: number }>;
}

/** On-device colour filters (Android). Null elsewhere. */
export const KayfFilters: KayfFiltersNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<KayfFiltersNative>('KayfFilters') : null;
