/** Something placed on a photo / video. x, y = its middle, in points of the stage. */
export type Layer = { id: string; x: number; y: number; scale: number; rot: number } & (
  | { type: 'text'; text: string; color: string; look: TextLook }
  | { type: 'emoji'; text: string }
  | { type: 'image'; uri: string; w: number; h: number }
);
export type TextLook = 'plain' | 'box' | 'soft';

export interface Stroke {
  color: string;
  width: number;
  /** x, y, x, y… in points of the stage. */
  points: number[];
}

export interface EditSound {
  title: string;
  uri: string;
  startMs: number;
  /** From «مكتبة الأصوات». */
  id?: string;
}

/** «أوضاع اللقطات» (videos). */
export const SPEEDS = [
  { value: 1, label: 'عادي' },
  { value: 0.5, label: 'بطيء' },
  { value: 2, label: 'سريع' },
] as const;

export const COLORS = [
  '#FFFFFF',
  '#000000',
  '#EF4444',
  '#FF9A3C',
  '#FACC15',
  '#22C55E',
  '#00B4D8',
  '#3B82F6',
  '#7C4DFF',
  '#F15BB5',
  '#8B5E3C',
];

export const strokesText = (list: Stroke[]) =>
  list
    .map((s) => {
      let p = '';
      for (let i = 0; i < s.points.length; i += 2)
        p += `${i ? ' ' : ''}${s.points[i]!.toFixed(1)},${s.points[i + 1]!.toFixed(1)}`;
      return `${s.color}|${s.width}|${p}`;
    })
    .join(';');

export const layerId = () => Math.random().toString(36).slice(2, 10);

/** Dark text on light colours. */
export const onColor = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return l > 150 ? '#000000' : '#FFFFFF';
};
