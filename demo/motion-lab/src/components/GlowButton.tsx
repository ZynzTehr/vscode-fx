import { palette, motion } from '../theme';

export function createGlowButton(label: string) {
  const button = document.createElement('button');
  button.className = 'glow-button';
  button.textContent = label;

  Object.assign(button.style, {
    color: palette.mint,
    transition: motion.smooth,
    boxShadow: `inset 0 0 16px ${palette.violet}24`,
  });

  return button;
}
