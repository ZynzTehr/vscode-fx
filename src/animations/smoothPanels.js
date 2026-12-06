/* VS Code FX — sidebar and panel entrance/exit motion.
   Native commands, focus, and layout stay synchronous; only paint is animated. */
(() => {
    window.__vscodeFXPanels?.dispose();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const controller = new AbortController();
    const states = new Map();
    let workbench;
    let observer;
    let frame;
    let disposed = false;

    const enabled = () => !reducedMotion.matches && document.body?.classList.contains('fx-smooth-panels');
    function rectOf(element) {
        const rect = element.getBoundingClientRect();
        return rect.width > 1 && rect.height > 1 && getComputedStyle(element).visibility !== 'hidden'
            ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
            : null;
    }
    function edgeOf(state, rect) {
        const area = workbench.getBoundingClientRect();
        if (state.kind !== 'panel' || rect.height > area.height * .65 && rect.width < area.width * .45) {
            return rect.left + rect.width / 2 < area.left + area.width / 2 ? 'left' : 'right';
        }
        return rect.top + rect.height / 2 < area.top + area.height / 2 ? 'top' : 'bottom';
    }
    function frames(edge) {
        const horizontal = edge === 'left' || edge === 'right';
        const direction = edge === 'left' || edge === 'top' ? -1 : 1;
        return [
            { opacity: 0, transform: horizontal ? `translateX(${direction * 28}px)` : `translateY(${direction * 22}px)` },
            { opacity: 1, transform: 'translate(0, 0)' },
        ];
    }
    function duration() {
        const speed = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fx-speed')) || 140;
        return Math.max(120, Math.min(700, speed / 140 * 360));
    }
    function clearMotion(state) {
        state.animation?.cancel();
        state.animation = null;
        state.exit?.remove();
        state.exit = null;
    }
    function snapshot(state) {
        const rect = rectOf(state.element);
        if (!rect) return;
        const clone = state.element.cloneNode(true);
        // Never mount duplicate webviews, scripts, or media. Embedded apps keep
        // their panel chrome during exit rather than starting a second app.
        for (const node of clone.querySelectorAll('iframe, webview, script, style, link, audio, video, object, embed')) node.remove();
        for (const node of clone.querySelectorAll('*')) {
            if (node.localName.includes('-')) { node.remove(); continue; }
            node.removeAttribute('id');
            node.removeAttribute('autofocus');
            for (const attr of Array.from(node.attributes)) {
                if (attr.name.startsWith('on')) node.removeAttribute(attr.name);
            }
        }
        clone.removeAttribute('id');
        const originalCanvases = state.element.querySelectorAll('canvas');
        clone.querySelectorAll('canvas').forEach((canvas, index) => {
            try { canvas.getContext('2d')?.drawImage(originalCanvases[index], 0, 0); } catch { /* Some WebGL frames cannot be copied. */ }
        });
        // Detached scrollers need their scroll positions restored after mounting.
        const scrolls = [];
        const originalScrolls = state.element.querySelectorAll('.monaco-scrollable-element');
        clone.querySelectorAll('.monaco-scrollable-element').forEach((node, index) => {
            const original = originalScrolls[index];
            if (original) scrolls.push([node, original.scrollLeft, original.scrollTop]);
        });
        state.snapshot = { clone, rect, scrolls, edge: edgeOf(state, rect) };
    }
    function close(state) {
        const saved = state.snapshot;
        state.snapshot = null;
        if (!saved) return;
        const exit = document.createElement('div');
        exit.className = `${workbench.className} fx-panel-exit`;
        exit.inert = true;
        exit.setAttribute('aria-hidden', 'true');
        exit.style.cssText = workbench.style.cssText;
        for (const [name, value] of Object.entries({ position: 'fixed', left: `${saved.rect.left}px`, top: `${saved.rect.top}px`,
            width: `${saved.rect.width}px`, height: `${saved.rect.height}px`, margin: '0', zIndex: '10000' })) {
            exit.style.setProperty(name.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`), value, 'important');
        }
        saved.clone.style.cssText += ';position:absolute!important;inset:0!important;width:100%!important;height:100%!important;';
        exit.appendChild(saved.clone);
        document.body.appendChild(exit);
        for (const [node, left, top] of saved.scrolls) { node.scrollLeft = left; node.scrollTop = top; }
        state.exit = exit;
        const animation = exit.animate(frames(saved.edge).reverse(), { duration: duration() * .85, easing: 'cubic-bezier(.4, 0, .8, .2)' });
        state.animation = animation;
        animation.onfinish = () => {
            if (state.animation === animation) clearMotion(state);
        };
    }
    function update() {
        frame = undefined;
        if (disposed || !workbench?.isConnected) return;
        for (const state of states.values()) {
            const rect = rectOf(state.element);
            const visible = !!rect;
            if (visible !== state.visible) {
                clearMotion(state);
                if (enabled()) {
                    if (visible) {
                        const animation = state.element.animate(frames(edgeOf(state, rect)), {
                            duration: duration(), easing: 'cubic-bezier(.16, 1, .3, 1)',
                        });
                        state.animation = animation;
                        animation.onfinish = () => {
                            if (state.animation === animation) { state.animation = null; snapshot(state); }
                        };
                    } else close(state);
                }
                state.visible = visible;
            }
        }
    }
    function schedule() {
        if (frame === undefined) frame = requestAnimationFrame(update);
    }
    function capture(event) {
        if (!enabled()) return;
        if (event.type === 'keydown') {
            if (!(event.metaKey || event.ctrlKey) || !['b', 'j', '`', 'w'].includes(event.key.toLowerCase())) return;
        } else if (!(event.target instanceof Element) || !event.target.closest('.action-label, .part.activitybar, .command-center')) return;
        // Capture before VS Code handles a toggle/close click or shortcut.
        for (const state of states.values()) if (state.visible) snapshot(state);
    }
    function start() {
        if (disposed) return;
        workbench = document.querySelector('.monaco-workbench');
        if (!workbench) { frame = requestAnimationFrame(start); return; }
        frame = undefined;
        for (const kind of ['sidebar', 'auxiliarybar', 'panel']) {
            const element = workbench.querySelector(`.part.${kind}`);
            if (element) states.set(kind, { kind, element, visible: !!rectOf(element) });
        }
        // Typing and terminal output do not trigger snapshots or layout reads.
        // Observe grid ancestors so hiding an ancestor also counts as a close.
        observer = new MutationObserver(records => {
            if (records.some(record => record.target === workbench || Array.from(states.values()).some(state =>
                record.target === state.element || record.target.contains(state.element)))) schedule();
        });
        observer.observe(workbench, { subtree: true, attributes: true, attributeFilter: ['class', 'style'], childList: true });
        document.addEventListener('pointerdown', capture, { capture: true, signal: controller.signal });
        document.addEventListener('keydown', capture, { capture: true, signal: controller.signal });
        reducedMotion.addEventListener('change', () => {
            if (reducedMotion.matches) for (const state of states.values()) clearMotion(state);
        }, { signal: controller.signal });
        // Fallback for non-pointer commands, without cloning on every keystroke.
        for (const state of states.values()) if (state.visible && enabled()) snapshot(state);
    }
    const api = {
        dispose() {
            disposed = true;
            controller.abort();
            observer?.disconnect();
            if (frame !== undefined) cancelAnimationFrame(frame);
            for (const state of states.values()) clearMotion(state);
            states.clear();
            if (window.__vscodeFXPanels === api) delete window.__vscodeFXPanels;
        },
    };
    window.__vscodeFXPanels = api;
    start();
})();
