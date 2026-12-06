/** VS Code FX — Particle Bursts on Keypress
 *  Tiny glowing particles spray outward from the cursor on every keystroke.
 *  Safe to inject more than once. */
(() => {
    'use strict';
    const key = '__vscodeFXParticles';
    window[key]?.dispose();

    const controller = new AbortController();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const forcedColors = matchMedia('(forced-colors: active)');
    const particles = [];
    const MAX_PARTICLES = 30;
    const PARTICLE_COUNT = 5;

    function getAccent() {
        const wb = document.querySelector('.monaco-workbench');
        if (!wb) return '#00bfff';
        return getComputedStyle(wb).getPropertyValue('--fx-accent').trim()
            || getComputedStyle(wb).getPropertyValue('--vscode-editorCursor-foreground').trim()
            || '#00bfff';
    }

    function hexToHSL(hex) {
        hex = hex.replace('#', '');
        if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
        const r = parseInt(hex.substr(0, 2), 16) / 255;
        const g = parseInt(hex.substr(2, 2), 16) / 255;
        const b = parseInt(hex.substr(4, 2), 16) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        let h, s, l = (max + min) / 2;
        if (max === min) { h = s = 0; }
        else {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            switch (max) {
                case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
                case g: h = ((b - r) / d + 2) / 6; break;
                case b: h = ((r - g) / d + 4) / 6; break;
            }
        }
        return { h: h * 360, s: s * 100, l: l * 100 };
    }

    function randomColor(accent) {
        try {
            const hsl = hexToHSL(accent);
            const hueShift = (Math.random() - 0.5) * 40;
            return `hsl(${hsl.h + hueShift}, ${Math.min(100, hsl.s + 10)}%, ${Math.min(85, hsl.l + 15)}%)`;
        } catch {
            return accent;
        }
    }

    function burst(x, y) {
        const accent = getAccent();
        for (let i = 0; i < PARTICLE_COUNT; i++) {
            const p = document.createElement('div');
            p.setAttribute('aria-hidden', 'true');
            const angle = Math.random() * Math.PI * 2;
            const velocity = 30 + Math.random() * 50;
            const size = 2 + Math.random() * 3;
            const dx = Math.cos(angle) * velocity;
            const dy = Math.sin(angle) * velocity - 20; // bias upward
            const color = randomColor(accent);

            Object.assign(p.style, {
                position: 'fixed',
                left: `${x}px`,
                top: `${y}px`,
                width: `${size}px`,
                height: `${size}px`,
                borderRadius: '50%',
                background: color,
                boxShadow: `0 0 ${size + 2}px ${color}`,
                pointerEvents: 'none',
                zIndex: '2147483647',
                willChange: 'transform, opacity',
            });
            document.body.appendChild(p);
            particles.push(p);

            // Animate with JS
            const start = performance.now();
            const duration = 300 + Math.random() * 200;
            function animate(now) {
                const t = Math.min((now - start) / duration, 1);
                const ease = 1 - (1 - t) * (1 - t); // ease out quad
                const px = x + dx * ease;
                const py = y + dy * ease + 40 * t * t; // gravity
                p.style.transform = `translate(${px - x}px, ${py - y}px) scale(${1 - t * 0.5})`;
                p.style.opacity = `${1 - t}`;
                if (t < 1) {
                    requestAnimationFrame(animate);
                } else {
                    p.remove();
                    const idx = particles.indexOf(p);
                    if (idx > -1) particles.splice(idx, 1);
                }
            }
            requestAnimationFrame(animate);
        }
        // Cap particles
        while (particles.length > MAX_PARTICLES) {
            const old = particles.shift();
            old.remove();
        }
    }

    // Only react to the editor's text input, never the terminal or other UI inputs.
    document.addEventListener('keydown', (e) => {
        if (reducedMotion.matches || forcedColors.matches) return;
        // Only fire for printable keys and common editing keys
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key.length > 1 && !['Backspace', 'Delete', 'Enter', 'Tab'].includes(e.key)) return;

        if (!(e.target instanceof Element)) return;
        const input = e.target.closest('.inputarea, .native-edit-context');
        const editor = input?.closest('.monaco-editor');
        if (!editor) return;

        // Scope to this editor so split panes cannot use another pane's cursor.
        const cursor = editor.querySelector('.cursor');
        if (!cursor) return;
        const rect = cursor.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        burst(rect.left + rect.width / 2, rect.top + rect.height / 2);
    }, { capture: true, signal: controller.signal });

    function dispose() {
        controller.abort();
        for (const p of particles) p.remove();
        particles.length = 0;
        delete window[key];
    }

    window[key] = { dispose };
})();
