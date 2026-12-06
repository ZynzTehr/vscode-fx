/** VS Code FX — Typing Combo Counter
 *  Shows a fading counter near the cursor displaying your typing streak.
 *  Resets after a 2-second pause. Gamifies coding.
 *  Safe to inject more than once. */
(() => {
    'use strict';
    const key = '__vscodeFXCombo';
    window[key]?.dispose();

    const controller = new AbortController();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let combo = 0;
    let resetTimer = null;
    let counterEl = null;
    const RESET_DELAY = 2000;
    const MIN_DISPLAY = 3; // Only show counter after 3 keystrokes

    function getAccent() {
        const wb = document.querySelector('.monaco-workbench');
        if (!wb) return '#00bfff';
        return getComputedStyle(wb).getPropertyValue('--fx-accent').trim() || '#00bfff';
    }

    function ensureCounter() {
        if (counterEl && document.body.contains(counterEl)) return counterEl;
        counterEl = document.createElement('div');
        counterEl.setAttribute('aria-hidden', 'true');
        Object.assign(counterEl.style, {
            position: 'fixed',
            pointerEvents: 'none',
            zIndex: '2147483647',
            fontFamily: 'JetBrains Mono, Menlo, Consolas, monospace',
            fontWeight: '700',
            fontSize: '14px',
            opacity: '0',
            transition: 'opacity 150ms ease, transform 150ms ease',
            textShadow: '0 0 8px currentColor',
            whiteSpace: 'nowrap',
        });
        document.body.appendChild(counterEl);
        return counterEl;
    }

    function updateDisplay() {
        const cursor = document.querySelector('.monaco-editor .cursor');
        if (!cursor) return;
        const rect = cursor.getBoundingClientRect();
        const el = ensureCounter();
        const accent = getAccent();

        if (combo < MIN_DISPLAY) {
            el.style.opacity = '0';
            return;
        }

        // Scale and color intensity based on streak
        const tier = combo < 10 ? 0 : combo < 25 ? 1 : combo < 50 ? 2 : 3;
        const colors = [accent, '#ffa500', '#ff4500', '#ff0040'];
        const labels = ['', 'Nice!', 'On Fire!', 'UNSTOPPABLE!'];
        const scales = [1, 1.1, 1.2, 1.4];

        el.style.color = colors[tier];
        el.textContent = `${combo}x ${labels[tier]}`;
        el.style.transform = `scale(${scales[tier]})`;
        el.style.left = `${rect.right + 12}px`;
        el.style.top = `${rect.top - 4}px`;
        el.style.opacity = '0.85';
    }

    function fadeOut() {
        if (counterEl) {
            counterEl.style.opacity = '0';
            counterEl.style.transform = 'scale(0.8)';
        }
    }

    document.addEventListener('keydown', (e) => {
        if (reducedMotion.matches) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key.length > 1 && !['Backspace', 'Delete', 'Enter', 'Tab'].includes(e.key)) return;

        // Only count if in editor
        const cursor = document.querySelector('.monaco-editor .cursor');
        if (!cursor) return;

        combo++;
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
            fadeOut();
            setTimeout(() => { combo = 0; }, 200);
        }, RESET_DELAY);

        updateDisplay();
    }, { capture: true, signal: controller.signal });

    function dispose() {
        controller.abort();
        clearTimeout(resetTimer);
        if (counterEl) counterEl.remove();
        counterEl = null;
        combo = 0;
        delete window[key];
    }

    window[key] = { dispose };
})();
