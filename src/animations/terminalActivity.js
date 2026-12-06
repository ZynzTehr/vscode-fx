/* VS Code FX — readable terminal activity. Keep the terminal canvas stationary:
   transient, noninteractive lights acknowledge input and batched output. */
(() => {
    window.__vscodeFXTerminalActivity?.dispose();
    const controller = new AbortController();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const forced = matchMedia('(forced-colors: active)');
    const states = new Map();
    let workbench, observer, discoveryFrame, disposed = false;
    const now = () => performance.now();
    const enabled = () => !disposed && !reduced.matches && !forced.matches &&
        !workbench?.matches('.hc-black, .hc-light') && document.body?.classList.contains('fx-terminal-activity');
    const speed = () => Math.max(.6, Math.min(1.5,
        (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fx-speed')) || 140) / 140));
    function geometry(state) {
        if (!enabled() || !state.node.isConnected || state.raw?.buffer?.active?.type === 'alternate' || state.raw?.hasSelection?.()) return null;
        const buffer = state.raw?.buffer?.active;
        // No motion while reading scrollback, even if the application keeps writing.
        if (!buffer || buffer.viewportY !== buffer.baseY) return null;
        const screen = state.node.querySelector('.xterm-screen');
        const rect = screen?.getBoundingClientRect(), pane = state.node.getBoundingClientRect();
        const cols = state.raw.cols, rows = state.raw.rows;
        if (!rect || rect.width < 2 || rect.height < 2 || pane.width < 2 || pane.height < 2 || !cols || !rows) return null;
        return { pane, screen: rect, width: rect.width / cols, height: rect.height / rows,
            x: Math.min(cols - 1, Math.max(0, buffer.cursorX)), y: Math.min(rows - 1, Math.max(0, buffer.cursorY)) };
    }
    function remove(state, kind) {
        const slot = state.layers.get(kind);
        if (!slot) return;
        slot.animation?.cancel(); slot.node.remove(); state.layers.delete(kind);
    }
    function clear(state) {
        for (const kind of Array.from(state.layers.keys())) remove(state, kind);
        if (state.frame !== undefined) cancelAnimationFrame(state.frame);
        state.frame = undefined; state.pending = ''; state.enterUntil = 0; state.pasteUntil = 0;
    }
    function paint(state, kind) {
        const g = geometry(state);
        if (!g) { clear(state); return; }
        // Reuse one light per channel instead of creating a DOM node per character.
        let slot = state.layers.get(kind);
        if (!slot) {
            const node = document.createElement('div');
            node.className = `${workbench.className} fx-terminal-activity-light fx-terminal-activity-${kind}`;
            node.inert = true; node.setAttribute('aria-hidden', 'true');
            document.body.appendChild(node);
            slot = { node }; state.layers.set(kind, slot);
        }
        slot.animation?.cancel();
        const { node } = slot;
        let frames, duration;
        if (kind === 'typing') {
            Object.assign(node.style, { left: `${g.screen.left + g.x * g.width}px`, top: `${g.screen.top + (g.y + 1) * g.height - 1}px`, width: `${g.width}px`, height: '1px' });
            frames = [{ opacity: .8, transform: 'scaleX(.6)' }, { opacity: 0, transform: 'scaleX(1.5)' }];
            duration = 140 * speed();
        } else if (kind === 'output') {
            Object.assign(node.style, { left: `${g.pane.right - 2}px`, top: `${g.pane.top + 5}px`, width: '2px', height: `${Math.max(1, g.pane.height - 10)}px` });
            frames = [{ opacity: 0, backgroundPosition: '0 100%' }, { opacity: .45, offset: .25 }, { opacity: 0, backgroundPosition: '0 -100%' }];
            duration = 650 * speed();
        } else {
            const paste = kind === 'paste';
            Object.assign(node.style, { left: `${g.screen.left}px`, top: `${paste ? g.screen.bottom - 2 : g.screen.top + (g.y + 1) * g.height - 1}px`,
                width: `${Math.min(g.screen.width, paste ? 220 : 110)}px`, height: '1px' });
            frames = [{ opacity: 0, transform: 'scaleX(.2)' }, { opacity: .85, transform: 'scaleX(1)', offset: .3 }, { opacity: 0, transform: 'scaleX(1)' }];
            duration = (paste ? 320 : 220) * speed();
        }
        const animation = node.animate(frames, { duration, easing: 'cubic-bezier(.2,.8,.2,1)' });
        slot.animation = animation;
        animation.onfinish = () => { if (state.layers.get(kind)?.animation === animation) remove(state, kind); };
    }
    function schedule(state) {
        if (state.frame !== undefined) return;
        state.frame = requestAnimationFrame(() => {
            state.frame = undefined;
            const pending = state.pending; state.pending = '';
            if (pending) paint(state, pending);
        });
    }
    function input(state, data) {
        if (!enabled()) return;
        state.inputUntil = now() + 220;
        // Inspect only control/length information; never retain/log command text.
        if (now() < state.pasteUntil || data.startsWith('\x1b[200~') || data.length > 1 && !data.startsWith('\x1b')) {
            state.pending = 'paste'; state.pasteUntil = 0; state.enterUntil = 0;
        } else if (data === '\r' || data === '\n') {
            state.enterUntil = now() + 700;
            remove(state, 'typing');
            return; // Wait for the terminal to paint the new line.
        } else if (data.length === 1 && (data >= ' ' || data === '\x7f' || data === '\b')) {
            if (now() - state.lastTyping < 65) return;
            state.lastTyping = now(); state.pending = 'typing';
        } else return; // Arrow keys, escape sequences and control shortcuts stay quiet.
        remove(state, 'output'); schedule(state);
    }
    function written(state) {
        if (!enabled()) return;
        if (state.enterUntil > now()) {
            state.enterUntil = 0; state.pending = 'newline'; schedule(state); return;
        }
        if (state.pending || now() < state.inputUntil || now() - state.lastOutput < 1000) return;
        state.lastOutput = now(); state.pending = 'output'; schedule(state);
    }
    function attach(state) {
        const raw = state.node.xterm;
        if (!raw || raw === state.raw) return;
        for (const subscription of state.subscriptions) subscription.dispose();
        state.subscriptions = []; clear(state); state.raw = raw;
        state.inputUntil = now() + 300; // Restored screen/initial prompt is not live activity.
        state.lastOutput = now();
        if (typeof raw.onData === 'function') state.subscriptions.push(raw.onData(data => input(state, data)));
        if (typeof raw.onWriteParsed === 'function') state.subscriptions.push(raw.onWriteParsed(() => written(state)));
        if (typeof raw.onSelectionChange === 'function') state.subscriptions.push(raw.onSelectionChange(() => { if (raw.hasSelection?.()) clear(state); }));
        if (typeof raw.onScroll === 'function') state.subscriptions.push(raw.onScroll(() => {
            if (raw.buffer?.active?.viewportY !== raw.buffer?.active?.baseY) clear(state);
        }));
        if (typeof raw.buffer?.onBufferChange === 'function') state.subscriptions.push(raw.buffer.onBufferChange(() => clear(state)));
    }
    function discover() {
        discoveryFrame = undefined;
        if (disposed || !workbench?.isConnected) return;
        const nodes = Array.from(workbench.querySelectorAll('.terminal-wrapper'));
        for (const [node, state] of states) if (!nodes.includes(node)) {
            clear(state); for (const subscription of state.subscriptions) subscription.dispose(); states.delete(node);
        }
        for (const node of nodes) {
            let state = states.get(node);
            if (!state) {
                state = { node, layers: new Map(), subscriptions: [], pending: '', lastTyping: -Infinity,
                    lastOutput: now(), inputUntil: 0, enterUntil: 0, pasteUntil: 0 };
                states.set(node, state);
            }
            attach(state);
            if (!geometry(state)) clear(state);
            else for (const kind of Array.from(state.layers.keys())) remove(state, kind); // Layout changed: retire old coordinates.
        }
    }
    function scheduleDiscovery() { if (discoveryFrame === undefined) discoveryFrame = requestAnimationFrame(discover); }
    function start() {
        if (disposed) return;
        workbench = document.querySelector('.monaco-workbench');
        if (!workbench) { discoveryFrame = requestAnimationFrame(start); return; }
        discoveryFrame = undefined; discover();
        observer = new MutationObserver(records => {
            for (const record of records) {
                if (!(record.target instanceof Element) || record.target.closest('.xterm')) continue;
                if (Array.from(states.values()).some(state => record.target.contains(state.node)) || record.target.matches('.terminal-xterm-host')) { scheduleDiscovery(); break; }
                if (record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element &&
                    (node.matches('.terminal-wrapper, .terminal-group') || node.querySelector('.terminal-wrapper')))) { scheduleDiscovery(); break; }
            }
        });
        observer.observe(workbench, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
        document.addEventListener('paste', event => {
            const node = event.target instanceof Element && event.target.closest('.terminal-wrapper');
            const state = node && states.get(node);
            if (state) state.pasteUntil = now() + 250;
        }, { capture: true, signal: controller.signal });
        for (const media of [reduced, forced]) media.addEventListener('change', () => {
            if (media.matches) for (const state of states.values()) clear(state);
        }, { signal: controller.signal });
    }
    const api = { dispose() {
        disposed = true; controller.abort(); observer?.disconnect();
        if (discoveryFrame !== undefined) cancelAnimationFrame(discoveryFrame);
        for (const state of states.values()) { clear(state); for (const subscription of state.subscriptions) subscription.dispose(); }
        states.clear();
        if (window.__vscodeFXTerminalActivity === api) delete window.__vscodeFXTerminalActivity;
    } };
    window.__vscodeFXTerminalActivity = api;
    start();
})();
