/**
 * Profile colours (like Telegram's, with more choices): each is a gradient
 * pair. The key travels to the server; the colours live only in the app, so
 * new ones can be added later. Unknown keys fall back to the purple default.
 */
export interface ProfileColor {
  key: string;
  colors: [string, string];
}

export const PROFILE_COLORS: ProfileColor[] = [
  { key: 'kayf', colors: ['#7B3FE4', '#4A1FA8'] },
  { key: 'violet', colors: ['#9B5DE5', '#5E2CA5'] },
  { key: 'lavender', colors: ['#B794F4', '#7F5AD5'] },
  { key: 'grape', colors: ['#6A0DAD', '#3B0764'] },
  { key: 'pink', colors: ['#F15BB5', '#B5179E'] },
  { key: 'rose', colors: ['#FF5C8A', '#C9184A'] },
  { key: 'red', colors: ['#EF4444', '#991B1B'] },
  { key: 'cherry', colors: ['#B91C1C', '#5B0F0F'] },
  { key: 'coral', colors: ['#FF7F50', '#E0533D'] },
  { key: 'sunset', colors: ['#FF9A3C', '#FF3C6E'] },
  { key: 'orange', colors: ['#FB923C', '#C2410C'] },
  { key: 'amber', colors: ['#F5B700', '#C27C0E'] },
  { key: 'gold', colors: ['#E9C46A', '#B8860B'] },
  { key: 'sand', colors: ['#D6B98C', '#9C7A4B'] },
  { key: 'brown', colors: ['#A0522D', '#5C2E14'] },
  { key: 'lime', colors: ['#A3E635', '#4D7C0F'] },
  { key: 'green', colors: ['#22C55E', '#15803D'] },
  { key: 'emerald', colors: ['#10B981', '#065F46'] },
  { key: 'forest', colors: ['#2D6A4F', '#1B4332'] },
  { key: 'olive', colors: ['#8A9A5B', '#556B2F'] },
  { key: 'mint', colors: ['#5EEAD4', '#0F9D8A'] },
  { key: 'teal', colors: ['#14B8A6', '#0F5F5A'] },
  { key: 'cyan', colors: ['#22D3EE', '#0E7490'] },
  { key: 'sky', colors: ['#38BDF8', '#0369A1'] },
  { key: 'blue', colors: ['#3B82F6', '#1E3A8A'] },
  { key: 'navy', colors: ['#1E40AF', '#0B1E4F'] },
  { key: 'indigo', colors: ['#6366F1', '#3730A3'] },
  { key: 'ocean', colors: ['#00B4D8', '#3A0CA3'] },
  { key: 'aurora', colors: ['#43E97B', '#38F9D7'] },
  { key: 'dusk', colors: ['#7F00FF', '#E100FF'] },
  { key: 'peach', colors: ['#FFB199', '#FF0844'] },
  { key: 'slate', colors: ['#64748B', '#1E293B'] },
  { key: 'graphite', colors: ['#4B5563', '#111827'] },
  { key: 'silver', colors: ['#C0C7D1', '#7B8794'] },
];

export const DEFAULT_COLOR = PROFILE_COLORS[0]!;

export function profileColor(key?: string | null): ProfileColor {
  return PROFILE_COLORS.find((c) => c.key === key) ?? DEFAULT_COLOR;
}
