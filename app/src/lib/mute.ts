import type { MuteChoice } from '@/api/endpoints';

/** «كتم الإشعارات»: how long. */
export const MUTE_OPTIONS: { key: MuteChoice; label: string }[] = [
  { key: '1h', label: 'ساعة' },
  { key: '8h', label: '8 ساعات' },
  { key: '2d', label: 'يومين' },
  { key: 'always', label: 'دائماً' },
];
