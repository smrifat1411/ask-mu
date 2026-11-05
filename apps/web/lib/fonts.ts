import { Anek_Bangla } from 'next/font/google';

import { cn } from '@kit/ui/utils';

/**
 * Anek Bangla draws Bangla and Latin as one design, which matters because
 * notices mix both scripts. The width axis gives the large date numerals
 * their condensed shape.
 */
const sans = Anek_Bangla({
  subsets: ['latin', 'bengali'],
  variable: '--font-sans-fallback',
  axes: ['wdth'],
  fallback: ['system-ui', 'Noto Sans Bengali', 'sans-serif'],
  preload: true,
});

export { sans };

export function getFontsClassName(theme?: string) {
  const dark = theme === 'dark';

  return cn(sans.variable, { dark, light: !dark });
}
