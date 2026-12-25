import type Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

type Icon = ComponentProps<typeof Ionicons>['name'];

/** Ready «كيف» designs: a gradient with a soft repeating pattern. */
export interface Design {
  key: string;
  label: string;
  colors: [string, string];
  icon: Icon;
}

export const DESIGNS: Design[] = [
  { key: 'kayf', label: 'كيف', colors: ['#2A0F5C', '#120726'], icon: 'chatbubbles' },
  { key: 'night', label: 'ليل', colors: ['#0B1E4F', '#050A1C'], icon: 'moon' },
  { key: 'stars', label: 'نجوم', colors: ['#1B1035', '#3B1C6B'], icon: 'star' },
  { key: 'hearts', label: 'قلوب', colors: ['#5C0F2E', '#2A0614'], icon: 'heart' },
  { key: 'nature', label: 'طبيعة', colors: ['#173D2A', '#0A1F14'], icon: 'leaf' },
  { key: 'ocean', label: 'بحر', colors: ['#06415C', '#03192B'], icon: 'water' },
  { key: 'desert', label: 'صحراء', colors: ['#5C3A14', '#2B1A08'], icon: 'sunny' },
  { key: 'music', label: 'موسيقى', colors: ['#2E1A6B', '#120A2E'], icon: 'musical-notes' },
  { key: 'coffee', label: 'قهوة', colors: ['#3E2416', '#1C0F08'], icon: 'cafe' },
  { key: 'space', label: 'فضاء', colors: ['#0D0221', '#2B0B4F'], icon: 'planet' },
  { key: 'paws', label: 'حيوانات', colors: ['#0F4C4C', '#062424'], icon: 'paw' },
  { key: 'games', label: 'ألعاب', colors: ['#3A0F5C', '#14052A'], icon: 'game-controller' },
];

/** Ready gradients (the «ألوان» tab); the user can also mix two colours. */
export const GRADIENTS: [string, string][] = [
  ['#1E0B3D', '#0B0418'],
  ['#3B1C6B', '#120726'],
  ['#4A1FA8', '#1A0A3D'],
  ['#0B1E4F', '#03081C'],
  ['#06415C', '#021622'],
  ['#0F4C4C', '#041B1B'],
  ['#173D2A', '#061209'],
  ['#5C3A14', '#1C1105'],
  ['#5C0F2E', '#1F0410'],
  ['#3E2416', '#120A06'],
  ['#2D2D2D', '#0A0A0A'],
  ['#111827', '#000000'],
  ['#FF9A3C', '#7A1F5C'],
  ['#7F00FF', '#1A0033'],
  ['#00B4D8', '#2A0A6B'],
  ['#43E97B', '#0B3D2A'],
];

/** Colours to mix a custom gradient from. */
export const MIX_COLORS = [
  '#000000',
  '#111827',
  '#2D2D2D',
  '#64748B',
  '#0B1E4F',
  '#1E40AF',
  '#3B82F6',
  '#06415C',
  '#00B4D8',
  '#0F4C4C',
  '#14B8A6',
  '#173D2A',
  '#22C55E',
  '#A3E635',
  '#5C3A14',
  '#E9C46A',
  '#F5B700',
  '#FB923C',
  '#EF4444',
  '#5C0F2E',
  '#F15BB5',
  '#7F00FF',
  '#4A1FA8',
  '#1E0B3D',
];

export const designOf = (key: string) => DESIGNS.find((d) => d.key === key) ?? DESIGNS[0]!;
