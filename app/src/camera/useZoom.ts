import { useMemo, useRef, useState } from 'react';
import { KayfScreen, type CameraInfo } from '@modules/kayf-screen';

const PLAIN: CameraInfo = {
  minZoom: 1,
  maxZoom: 8,
  phoneZoom: 1,
  evMin: -2,
  evMax: 2,
  stabilizers: [],
  model: '',
  lenses: '',
};

/** «1x», «0.6x», «100x». */
export const zoomLabel = (z: number) => `${z >= 9.95 ? Math.round(z) : z.toFixed(1).replace(/\.0$/, '')}x`;

/**
 * Zoom as people read it (0.6x, 1x … 100x), up to this phone's own maximum.
 * The camera goes as far as the phone lets apps; anything past that is digital:
 * the preview is enlarged by `digital`, and the photo / video cropped after.
 */
export function useZoom(front: boolean) {
  const info = useMemo(() => {
    try {
      return KayfScreen?.cameraInfo?.(front) ?? PLAIN;
    } catch {
      return PLAIN;
    }
  }, [front]);
  const min = Math.min(1, info.minZoom);
  const max = Math.max(1, info.maxZoom, info.phoneZoom);
  const [zoom, setZoom] = useState(1);
  const now = useRef(1);

  /** The digital part of a zoom value (1 = none). */
  const digitalOf = (z: number) => Math.max(1, z / Math.max(1, info.maxZoom));

  function zoomTo(z: number) {
    const next = Math.min(max, Math.max(min, z));
    now.current = next;
    setZoom(next);
    KayfScreen?.setZoom?.(front, Math.min(next, info.maxZoom));
  }

  /** «1 · 5 · 10 · 50 · 100»: as far as this phone goes, ending at its own maximum. */
  const stops = useMemo(() => {
    const all = [...(min < 0.95 ? [min] : []), 1, 5, 10, 50, 100].filter((z) => z <= max * 1.001);
    if (max > all[all.length - 1]! * 1.2) all.push(max);
    return all.length > 1 ? all : [];
  }, [min, max]);

  return {
    info,
    min,
    max,
    zoom,
    now,
    zoomTo,
    /** After the camera was opened again: the same zoom. */
    again: () => KayfScreen?.setZoom?.(front, Math.min(now.current, info.maxZoom)),
    digital: digitalOf(zoom),
    digitalNow: () => digitalOf(now.current),
    stops,
    /** expo-camera's own number (0..1 of the maximum), so it opens at the same zoom. */
    share: Math.min(1, Math.max(1, zoom) / Math.max(1, info.maxZoom)),
  };
}
