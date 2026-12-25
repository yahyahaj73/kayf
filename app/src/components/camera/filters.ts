import { KayfFilters } from '@modules/kayf-filters';

/**
 * Colour / light filters for photos taken in the app (on the phone, nothing
 * leaves it). Each one is a 4x5 Android ColorMatrix (offsets in 0–255).
 * Videos aren't filtered yet (that needs re-encoding the video).
 */
export interface Filter {
  key: string;
  label: string;
  matrix: number[];
}

const IDENTITY = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

// prettier-ignore
function saturation(s: number, scale = 1, offset = 0): number[] {
  const r = 0.2126 * (1 - s);
  const g = 0.7152 * (1 - s);
  const b = 0.0722 * (1 - s);
  return [
    (r + s) * scale,
    g * scale,
    b * scale,
    0,
    offset,
    r * scale,
    (g + s) * scale,
    b * scale,
    0,
    offset,
    r * scale,
    g * scale,
    (b + s) * scale,
    0,
    offset,
    0,
    0,
    0,
    1,
    0,
  ];
}

function tint(r: number, g: number, b: number, or = 0, og = 0, ob = 0): number[] {
  return [r, 0, 0, 0, or, 0, g, 0, 0, og, 0, 0, b, 0, ob, 0, 0, 0, 1, 0];
}

function contrast(c: number, shift = 0): number[] {
  const o = 128 * (1 - c) + shift;
  return tint(c, c, c, o, o, o);
}

export const FILTERS: Filter[] = [
  { key: 'none', label: 'بدون', matrix: IDENTITY },
  { key: 'warm', label: 'دافئ', matrix: tint(1.08, 1.0, 0.86, 12, 4, 0) },
  { key: 'cool', label: 'بارد', matrix: tint(0.9, 1.0, 1.12, 0, 4, 14) },
  { key: 'vivid', label: 'زاهي', matrix: saturation(1.6) },
  { key: 'bright', label: 'فاتح', matrix: tint(1.12, 1.12, 1.12, 14, 14, 14) },
  { key: 'drama', label: 'درامي', matrix: contrast(1.3, -12) },
  { key: 'fade', label: 'باهت', matrix: saturation(0.55, 0.88, 26) },
  { key: 'mono', label: 'أبيض وأسود', matrix: saturation(0) },
  {
    key: 'sepia',
    label: 'قديم',
    matrix: [0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0],
  },
  { key: 'night', label: 'ليلي', matrix: tint(0.82, 0.9, 1.15, -10, -6, 18) },
  { key: 'kayf', label: 'كيف', matrix: tint(1.05, 0.88, 1.12, 18, 0, 30) },
];

/** «التنميق»: a little more light, contrast and colour. */
export const ENHANCE: Filter = { key: 'enhance', label: 'التنميق', matrix: enhanceMatrix() };

function enhanceMatrix() {
  // Saturation 1.18, then contrast 1.08 with +8 light.
  const m = saturation(1.18);
  const offset = 128 * (1 - 1.08) + 8;
  return m.map((v, i) => (i >= 15 ? v : i % 5 === 4 ? offset : v * 1.08));
}

/** Applies a filter natively; returns null where filters aren't available (web). */
export async function applyFilter(uri: string, f: Filter, maxSide = 1600) {
  if (f.key === 'none' || !KayfFilters) return null;
  return KayfFilters.apply(uri, f.matrix, maxSide);
}

export const filtersAvailable = !!KayfFilters;
