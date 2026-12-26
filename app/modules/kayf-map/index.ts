import type { ComponentType } from 'react';
import { Platform, StyleProp, ViewStyle } from 'react-native';
import { requireNativeView, requireOptionalNativeModule } from 'expo';

export interface GoogleMapProps {
  style?: StyleProp<ViewStyle>;
  /** A light picture of the map, for messages. */
  still: boolean;
  /** Latitude, longitude. */
  center: [number, number];
  zoom: number;
  follow: boolean;
  satellite: boolean;
  /** One more = back to `center`. */
  back: number;
  markers: { lat: number; lng: number; acc?: number; letter?: string }[];
  onDrawn?: () => void;
  onMoved?: () => void;
}

const native = Platform.OS === 'android' ? requireOptionalNativeModule<{ ready(): boolean }>('KayfMap') : null;

/** Google's map, where the phone has Google's services and the build has its key; else null. */
export const GoogleMap: ComponentType<GoogleMapProps> | null = native?.ready() ? requireNativeView('KayfMap') : null;
