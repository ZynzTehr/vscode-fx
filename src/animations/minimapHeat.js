/** VS Code FX — Minimap Heat Glow
 *  The minimap subtly glows warmer in areas you've recently edited.
 *  Tracks cursor positions and applies a gradient overlay.
 *  Safe to inject more than once. */
(() => {
    'use strict';
    const key = '__vscodeFXMinimapHeat';
    window[key]?.dispose();

    const controller = new AbortController();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let overlay = null;
    const editPositions = []; // { line, timestamp }
    const MAX_EDITS = 50;
    const FADE_MS = 30000; // edits fade over 30 seconds

    function getAccent() {
        const wb = document.querySelector('.monaco-workbench');
        if (!wb) return '#00bfff';
        return getComputedStyle(wb).getPropertyValue('--fx-accent').trim() || '#00bfff';
    }

    function ensureOverlay() {
        const minimap = document.querySelector('.monaco-editor .minimap');
        if (!minimap) return null;
        if (overlay && overlay.parentElement === minimap) return overlay;
        if (overlay) overlay.remove();
        overlay = document.createElement('div');
        overlay.setAttribute('aria-hidden', 'true');
        Object.assign(overlay.style, {
            position: 'absolute',
            top: '0',
            left: '0',
            right: '0',
            bottom: '0',
            pointerEvents: 'none',
            zIndex: '1',
            mixBlendMode: 'screen',
            opacity: '0.4',
            transition: 'background 500ms ease',
        });
        minimap.style.position = 'relative';
        minimap.appendChild(overlay);
        return overlay;
    }

    function updateHeatmap() {
        if (reducedMotion.matches) return;
        const el = ensureOverlay();
        if (!el) return;

        const now = Date.now();
        // Remove old edits
        while (editPositions.length > 0 && now - editPositions[0].timestamp > FADE_MS) {
            editPositions.shift();
        }
        if (editPositions.length === 0) {
            el.style.background = 'transparent';
            return;
        }

        const accent = getAccent();
        // Build gradient stops based on edit density
        const minimap = el.parentElement;
        const totalHeight = minimap ? minimap.scrollHeight || minimap.clientHeight : 1000;
        const editorEl = document.querySelector('.monaco-editor .view-lines');
        const totalLines = editorEl ? editorEl.children.length * 4 : 200; // rough estimate

        const stops = [];
        for (const edit of editPositions) {
            const age = (now - edit.timestamp) / FADE_MS;
            const intensity = Math.max(0, 1 - age) * 0.6;
            const pct = Math.min(100, Math.max(0, (edit.line / totalLines) * 100));
            stops.push({ pct, intensity });
        }

        // Build radial gradients at each edit position
        const gradients = stops.map(s =>
            `radial-gradient(circle at 50% ${s.pct}%, color-mix(in srgb, ${accent} ${Math.round(s.intensity * 100)}%, transparent) 0%, transparent 30%)`
        ).join(', ');

        el.style.background = gradients || 'transparent';
    }

    // Track edits via cursor position changes during typing
    let lastLine = -1;
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        // Estimate current line from cursor position
        const cursor = document.querySelector('.monaco-editor .cursor');
        if (!cursor) return;
        const editorLines = document.querySelector('.monaco-editor .view-lines');
        if (!editorLines) return;
        const editorRect = editorLines.getBoundingClientRect();
        const cursorRect = cursor.getBoundingClientRect();
        const lineHeight = parseFloat(getComputedStyle(editorLines).lineHeight) || 20;
        const line = Math.round((cursorRect.top - editorRect.top) / lineHeight);

        if (line !== lastLine || e.key.length === 1) {
            editPositions.push({ line, timestamp: Date.now() });
            if (editPositions.length > MAX_EDITS) editPositions.shift();
            lastLine = line;
        }
    }, { capture: true, signal: controller.signal });

    // Update heatmap periodically
    const interval = setInterval(updateHeatmap, 1000);

    function dispose() {
        controller.abort();
        clearInterval(interval);
        if (overlay) overlay.remove();
        overlay = null;
        editPositions.length = 0;
        delete window[key];
    }

    window[key] = { dispose };
})();
