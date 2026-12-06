/** VS Code FX — Cursor Ripple
 *  A ripple effect blooms outward from the cursor when you click to place it.
 *  Safe to inject more than once. */
(() => {
    'use strict';
    const key = '__vscodeFXCursorRipple';
    window[key]?.dispose();

    const controller = new AbortController();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

    function getAccent() {
        const wb = document.querySelector('.monaco-workbench');
        if (!wb) return '#00bfff';
        return getComputedStyle(wb).getPropertyValue('--fx-accent').trim()
            || getComputedStyle(wb).getPropertyValue('--vscode-editorCursor-foreground').trim()
            || '#00bfff';
    }

    function spawnRipple(x, y) {
        const accent = getAccent();
        const size = 60;

        const ripple = document.createElement('div');
        ripple.setAttribute('aria-hidden', 'true');
        Object.assign(ripple.style, {
            position: 'fixed',
            left: `${x - size / 2}px`,
            top: `${y - size / 2}px`,
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: '50%',
            border: `2px solid ${accent}`,
            boxShadow: `0 0 12px ${accent}, inset 0 0 8px ${accent}`,
            pointerEvents: 'none',
            zIndex: '2147483646',
            opacity: '0.7',
            transform: 'scale(0.1)',
            willChange: 'transform, opacity',
        });
        document.body.appendChild(ripple);

        const start = performance.now();
        const duration = 450;

        function animate(now) {
            const t = Math.min((now - start) / duration, 1);
            const ease = 1 - Math.pow(1 - t, 3); // ease out cubic
            ripple.style.transform = `scale(${0.1 + ease * 0.9})`;
            ripple.style.opacity = `${0.7 * (1 - t)}`;
            if (t < 1) {
                requestAnimationFrame(animate);
            } else {
                ripple.remove();
            }
        }
        requestAnimationFrame(animate);
    }

    // Listen for mousedown inside the editor area
    document.addEventListener('mousedown', (e) => {
        if (reducedMotion.matches) return;
        // Check if click is inside the editor lines area
        const target = e.target;
        if (!target || !target.closest) return;
        const editorArea = target.closest('.monaco-editor .view-lines') ||
                          target.closest('.monaco-editor .margin-view-overlays') ||
                          target.closest('.monaco-editor .lines-content');
        if (!editorArea) return;

        // Ripple from click position directly (cursor DOM hasn't moved yet)
        spawnRipple(e.clientX, e.clientY);
    }, { capture: true, signal: controller.signal });

    function dispose() {
        controller.abort();
        delete window[key];
    }

    window[key] = { dispose };
})();
