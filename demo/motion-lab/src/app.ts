import { palette, motion } from './theme';
import { createGlowButton } from './components/GlowButton';

// A little motion. A workspace that feels like yours.
export function createWorkspace(name = 'Motion Lab') {
  const welcome = document.querySelector<HTMLDivElement>('#welcome');
  const button = createGlowButton('Make it glow');

  const workspace = {
    name,
    accent: palette.violet,
    transition: motion.smooth,
    features: ['glow', 'ripples', 'smooth tabs'],
  };

  button.addEventListener('click', () => {
    welcome?.classList.toggle('is-active');
    console.info('✨ Your workspace, with a little more life.');
  });

  welcome?.append(button);
  return workspace;
}

createWorkspace();
