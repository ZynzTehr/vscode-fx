// Pick the mood. Keep the code readable.
export const palette = {
  violet: '#a78bfa',
  cyan: '#67e8f9',
  mint: '#6ee7b7',
  canvas: '#0b1020',
} as const;

export const motion = {
  quick: '140ms ease-out',
  smooth: '260ms cubic-bezier(.2, .8, .2, 1)',
  relaxed: '390ms cubic-bezier(.2, .8, .2, 1)',
} as const;

export type Accent = keyof typeof palette;
