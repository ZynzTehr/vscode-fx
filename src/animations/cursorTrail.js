/** VS Code FX — Cursor Trail (JS-based)
 *  Leaves fading ghost copies of the cursor behind as it moves.
 *  Safe to inject more than once. */
(() => {
    'use strict';
    const key = '__vscodeFXCursorTrail';
    window[key]?.dispose();

    const controller = new AbortController();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const ghosts = [];
    const MAX_GHOSTS = 6;
    let lastRect = null;
    let raf = null;

    function getAccent() {
        const wb = document.querySelector('.monaco-workbench');
        if (!wb) return '#00bfff';
        return getComputedStyle(wb).getPropertyValue('--fx-accent').trim()
            || getComputedStyle(wb).getPropertyValue('--vscode-editorCursor-foreground').trim()
            || '#00bfff';
    }

    function spawnGhost(rect) {
        const ghost = document.createElement('div');
        ghost.setAttribute('aria-hidden', 'true');
        const accent = getAccent();
        Object.assign(ghost.style, {
            position: 'fixed',
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            background: accent,
            opacity: '0.5',
            pointerEvents: 'none',
            zIndex: '2147483646',
            transition: 'opacity 350ms ease-out',
            boxShadow: `0 0 6px ${accent}`,
            willChange: 'opacity',
        });
        document.body.appendChild(ghost);
        // Trigger fade
        requestAnimationFrame(() => {
            ghost.style.opacity = '0';
        });
        ghosts.push(ghost);
        // Cleanup
        setTimeout(() => {
            ghost.remove();
            const idx = ghosts.indexOf(ghost);
            if (idx > -1) ghosts.splice(idx, 1);
        }, 380);
        // Cap ghost count
        while (ghosts.length > MAX_GHOSTS) {
            const old = ghosts.shift();
            old.remove();
        }
    }

    function track() {
        if (reducedMotion.matches) { raf = requestAnimationFrame(track); return; }
        const cursor = document.querySelector('.monaco-editor .cursor');
        if (cursor) {
            const rect = cursor.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                if (lastRect &&
                    (Math.abs(rect.left - lastRect.left) > 1 || Math.abs(rect.top - lastRect.top) > 1)) {
                    spawnGhost(lastRect);
                }
                lastRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
            }
        }
        raf = requestAnimationFrame(track);
    }

    track();

    function dispose() {
        controller.abort();
        if (raf) cancelAnimationFrame(raf);
        for (const g of ghosts) g.remove();
        ghosts.length = 0;
        delete window[key];
    }

    window[key] = { dispose };
})();
