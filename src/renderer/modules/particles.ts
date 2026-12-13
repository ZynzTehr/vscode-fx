import { randomAccentVariant } from "../color";
import { WorkbenchRuntime } from "../runtime";
import { FxDisposable } from "../types";

const MAX_PARTICLES = 30;
const PARTICLE_COUNT = 5;

/**
 * Particle bursts on editor keystrokes.
 * Scoped strictly to Monaco's editor input, safe with rgba/hex/hsl theme accents,
 * and driven by Web Animations API with clean teardown on dispose/a11y changes.
 */
export function mountParticles(runtime: WorkbenchRuntime): FxDisposable {
  const active = new Map<HTMLDivElement, Animation>();

  function removeParticle(node: HTMLDivElement): void {
    active.get(node)?.cancel();
    active.delete(node);
    node.remove();
  }

  function clear(): void {
    for (const node of Array.from(active.keys())) removeParticle(node);
  }

  function burst(x: number, y: number, editor: Element): void {
    const accent = runtime.getAccentColor(editor);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      while (active.size >= MAX_PARTICLES) {
        const oldest = active.keys().next().value;
        if (oldest) removeParticle(oldest);
        else break;
      }

      const particle = document.createElement("div");
      particle.className = "fx-ephemeral fx-particle";
      particle.setAttribute("aria-hidden", "true");
      particle.inert = true;

      const angle = Math.random() * Math.PI * 2;
      const velocity = 30 + Math.random() * 50;
      const size = 2 + Math.random() * 3;
      const dx = Math.cos(angle) * velocity;
      const dy = Math.sin(angle) * velocity - 20;
      const color = randomAccentVariant(accent);

      Object.assign(particle.style, {
        position: "fixed",
        left: `${x}px`,
        top: `${y}px`,
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "50%",
        background: color,
        boxShadow: `0 0 ${size + 2}px ${color}`,
        pointerEvents: "none",
        zIndex: "2147483647",
        willChange: "transform, opacity",
      });
      document.body.appendChild(particle);

      const duration = 300 + Math.random() * 200;
      const animation = particle.animate(
        [
          { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
          {
            transform: `translate(${(dx * 0.75).toFixed(1)}px, ${(dy * 0.75 + 10).toFixed(1)}px) scale(0.75)`,
            opacity: 0.55,
            offset: 0.5,
          },
          {
            transform: `translate(${dx.toFixed(1)}px, ${(dy + 40).toFixed(1)}px) scale(0.5)`,
            opacity: 0,
          },
        ],
        { duration, easing: "cubic-bezier(.2, .7, .4, 1)" }
      );
      active.set(particle, animation);
      animation.onfinish = () => {
        if (active.get(particle) === animation) removeParticle(particle);
      };
    }
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length > 1 && !["Backspace", "Delete", "Enter", "Tab"].includes(e.key)) return;
      if (!(e.target instanceof Element)) return;

      const input = e.target.closest(".inputarea, .native-edit-context");
      const editor = input?.closest(".monaco-editor");
      if (!editor || !runtime.isMotionAllowed(editor)) return;

      const cursor = editor.querySelector(".cursor");
      const rect = runtime.getRect(cursor, 0);
      if (!rect) return;
      burst(rect.left + rect.width / 2, rect.top + rect.height / 2, editor);
    },
    { capture: true, signal: runtime.signal }
  );

  const a11ySub = runtime.onAccessibilityChange(clear);

  return {
    dispose() {
      a11ySub.dispose();
      clear();
    },
  };
}
