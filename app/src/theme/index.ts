import { Platform } from 'react-native';

/** Colours and spacing of the كيف design. */
export const colors = {
  background: '#0E0B1A',
  surface: '#1A1528',
  surfaceRaised: '#231C36',
  border: '#2E2546',
  primary: '#7C4DFF',
  primaryLight: '#A688FF',
  primaryDark: '#5B2FE0',
  text: '#FFFFFF',
  textMuted: '#A9A3BC',
  textFaint: '#6F6886',
  danger: '#FF4D6D',
  success: '#3DDC84',
  warning: '#FFB020',
} as const;

export const radius = { sm: 10, md: 16, lg: 22, pill: 999 } as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const font = {
  title: { fontSize: 24, fontWeight: '700' as const },
  heading: { fontSize: 18, fontWeight: '700' as const },
  body: { fontSize: 16, fontWeight: '400' as const },
  small: { fontSize: 13, fontWeight: '400' as const },
};

/**
 * Text on the right side of the screen. Phones swap left / right for <Text> in a
 * right-to-left app (not for <TextInput>), browsers don't.
 */
export const alignRight = Platform.OS === 'web' ? ('right' as const) : ('left' as const);
