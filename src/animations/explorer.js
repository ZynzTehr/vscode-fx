/* VS Code FX — Explorer tree motion. Observe the rendered tree, never delay
   commands or file operations. Rows are identified by tree path, not DOM node:
   Monaco reuses those nodes when scrolling and changing folders. */
(() => {
    'use strict';
    window.__vscodeFXExplorer?.dispose();
    const controller = new AbortController();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const forced = matchMedia('(forced-colors: active)');
    const animations = new Map();
    const ghosts = new Set();
    let root, rows, layer, beam, treeObserver, discovery, resizeObserver;
    let previous = new Map();
    let frame, scrollTimer, scrollUntil = 0, wheelUntil = 0;
    let scrollOffset, draggingScrollbar = false;
    let intent = { kind: '', until: 0 };
    let focusKey, focusTop, focusHeight;
    let disposed = false;
    let wasVisible = false;

    const now = () => performance.now();
    const enabled = () => !reduced.matches && !forced.matches &&
        document.body?.classList.contains('fx-explorer-motion') &&
        !root?.closest('.hc-black, .hc-light');
    const duration = () => parseFloat(getComputedStyle(document.documentElement)
        .getPropertyValue('--fx-explorer-duration')) || 220;
    function cancel(node) {
        animations.get(node)?.cancel();
        animations.delete(node);
    }
    function animate(node, keyframes, options = {}, finished) {
        cancel(node);
        const animation = node.animate(keyframes, {
            duration: duration(), easing: 'cubic-bezier(.2, .8, .2, 1)', ...options,
        });
        animations.set(node, animation);
        animation.onfinish = () => {
            if (animations.get(node) !== animation) return;
            animations.delete(node);
            finished?.();
        };
    }
    function clearMotion() {
        for (const animation of animations.values()) animation.cancel();
        animations.clear();
        for (const ghost of ghosts) ghost.remove();
        ghosts.clear();
        if (beam) beam.hidden = true;
        focusKey = focusTop = focusHeight = undefined;
    }
    function read() {
        const result = new Map();
        if (!rows) return result;
        const path = [];
        const occurrences = new Map();
        const area = root.getBoundingClientRect();
        const rowArea = rows.getBoundingClientRect();
        // Only viewport rows are mounted by Monaco. Keep a bound as a safeguard
        // for other list implementations and very large windows.
        for (const node of Array.from(rows.children).slice(0, 160)) {
            if (!node.matches('.monaco-list-row')) continue;
            const names = Array.from(node.querySelectorAll('.label-name')).map(label => label.textContent);
            const name = names.join('/') || node.getAttribute('aria-label') || '';
            const level = Number(node.getAttribute('aria-level')) || 1;
            path.length = level - 1;
            const parent = path[level - 2] || `@${level}`;
            const branch = `${parent}/${name}`;
            path[level - 1] = branch;
            const occurrence = occurrences.get(branch) || 0;
            occurrences.set(branch, occurrence + 1);
            const key = `${branch}\0${occurrence}`;
            const top = rowArea.top - area.top + (parseFloat(node.style.top) || 0);
            const height = parseFloat(node.style.height) || node.offsetHeight || 22;
            const rowRect = node.getBoundingClientRect();
            result.set(key, {
                key, node, top, height, name, level,
                left: rowRect.left - area.left, width: rowRect.width,
                index: Number(node.getAttribute('data-index')),
                expanded: node.getAttribute('aria-expanded'),
                focused: node.classList.contains('focused'),
                editing: !!node.querySelector('input, textarea'),
                visible: top + height > 0 && top < area.height,
                className: node.className,
                // Strings retain a removed row's appearance without mounting or
                // cloning whole trees during scroll. Scroll frames reuse caches.
                markup: now() < scrollUntil ? previous.get(key)?.markup : node.innerHTML,
            });
        }
        return result;
    }
    function exit(item) {
        if (!item.markup || !item.visible || item.editing || ghosts.size >= 32) return;
        const ghost = document.createElement('div');
        ghost.className = `${item.className} fx-explorer-ghost`;
        ghost.innerHTML = item.markup;
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        for (const node of ghost.querySelectorAll('input, textarea, iframe, webview, script, style, link, object, embed')) node.remove();
        for (const node of ghost.querySelectorAll('*')) {
            if (node.localName.includes('-')) { node.remove(); continue; }
            node.removeAttribute('id');
            for (const attribute of Array.from(node.attributes)) {
                if (attribute.name.startsWith('on')) node.removeAttribute(attribute.name);
            }
        }
        Object.assign(ghost.style, { left: `${item.left}px`, width: `${item.width}px`, top: `${item.top}px`, height: `${item.height}px` });
        layer.appendChild(ghost);
        ghosts.add(ghost);
        animate(ghost, [{ opacity: .85, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-8px)' }],
            { duration: duration() * .75 }, () => { ghosts.delete(ghost); ghost.remove(); });
    }
    function focus(current, scrolling) {
        const item = Array.from(current.values()).find(row => row.focused);
        if (!item || item.editing || !item.visible || !enabled()) {
            beam.hidden = true;
            focusKey = undefined;
            return;
        }
        const changed = item.key !== focusKey;
        if (changed || item.top !== focusTop || item.height !== focusHeight) {
            const from = focusTop;
            const fromHeight = focusHeight;
            Object.assign(beam.style, { left: `${item.left}px`, transform: `translateY(${item.top}px)`, height: `${item.height}px` });
            if (changed && from !== undefined && !scrolling && Math.abs(from - item.top) < root.clientHeight) {
                animate(beam, [
                    { transform: `translateY(${from}px)`, height: `${fromHeight}px` },
                    { transform: `translateY(${item.top}px)`, height: `${item.height}px` },
                ], { duration: Math.min(150, duration() * .55) });
            } else cancel(beam);
        }
        beam.hidden = false;
        focusKey = item.key; focusTop = item.top; focusHeight = item.height;
    }
    function update() {
        frame = undefined;
        if (!root?.isConnected) { detach(); discover(); return; }
        if (!rows?.isConnected) { attach(root); return; }
        const area = root.getBoundingClientRect();
        const visible = area.width > 1 && area.height > 1;
        if (!visible) { clearMotion(); previous.clear(); wasVisible = false; return; }
        // Monaco often scrolls by moving the rows container rather than firing
        // a native DOM scroll event (notably its draggable custom scrollbar).
        const offset = rows.getBoundingClientRect().top - area.top;
        if (scrollOffset !== undefined && Math.abs(offset - scrollOffset) > .5) onScroll({ target: root });
        scrollOffset = offset;
        const current = read();
        const scrolling = draggingScrollbar || now() < scrollUntil;
        const activeIntent = now() < intent.until ? intent.kind : '';
        const expansion = Array.from(current).some(([key, item]) => previous.has(key) &&
            item.expanded !== previous.get(key).expanded);
        if (expansion) intent = { kind: 'structure', until: now() + 2200, treeChange: true };
        // Cancel effects immediately when Monaco gives an animated DOM row to
        // another item; otherwise recycled rows inherit somebody else's motion.
        for (const old of previous.values()) {
            const item = current.get(old.key);
            if (!item || item.node !== old.node) cancel(old.node);
        }
        const structural = expansion || ['structure', 'collapseAll', 'create', 'edit', 'delete', 'refresh'].includes(activeIntent);
        const treeScroll = scrolling && now() >= wheelUntil &&
            (expansion || now() < intent.until && (intent.treeChange || activeIntent === 'collapseAll'));
        const idleChange = !activeIntent && !Array.from(current.values()).some(item => item.editing);
        if (wasVisible && enabled() && (!scrolling || treeScroll) && (structural || idleChange)) {
            let stagger = 0;
            for (const old of previous.values()) if (!current.has(old.key)) exit(old);
            for (const [key, item] of current) {
                if (!item.visible) continue;
                const old = previous.get(key);
                if (old) {
                    const delta = old.top - item.top;
                    if (Math.abs(delta) > .5 && Math.abs(delta) < area.height) {
                        animate(item.node, [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }]);
                    }
                } else {
                    if (item.editing && Array.from(previous.values()).some(old => old.node === item.node && old.editing)) continue;
                    animate(item.node, [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'translateY(0)' }],
                        { delay: Math.min(stagger++ * 16, 80), fill: 'backwards' });
                    if (activeIntent === 'create' || activeIntent === 'edit') {
                        const label = item.node.querySelector('.explorer-item');
                        if (label) animate(label, [{ filter: 'brightness(1.5)' }, { filter: 'brightness(1)' }], { duration: duration() * 1.5 });
                    }
                }
            }
        } else if (scrolling && now() >= wheelUntil && ['create', 'edit'].includes(activeIntent)) {
            // Auto-revealing a new item may scroll the list. Pulse only that
            // focused item, never all rows entering the viewport.
            const item = Array.from(current.values()).find(row => row.focused && !previous.has(row.key));
            const label = item?.node.querySelector('.explorer-item');
            if (label) animate(label, [{ opacity: .4 }, { opacity: 1 }]);
        }
        focus(current, scrolling);
        previous = current;
        wasVisible = true;
    }
    function schedule() {
        if (frame === undefined && !disposed) frame = requestAnimationFrame(update);
    }
    function arm(kind, lifetime = 2500) {
        if (!root || !enabled()) return;
        // Refresh the pre-operation baseline while rows still exist.
        if (now() >= scrollUntil) previous = read();
        intent = { kind, until: now() + lifetime };
    }
    function onPointer(event) {
        if (!(event.target instanceof Element) || !root) return;
        const target = event.target;
        if (root.contains(target)) {
            if (target.closest('.scrollbar')) { draggingScrollbar = true; onScroll(event); return; }
            const row = target.closest('.monaco-list-row');
            if (target.closest('input, textarea')) return;
            arm(row?.hasAttribute('aria-expanded') ? 'structure' : 'select', 2200);
        } else {
            const action = target.closest('.action-label');
            if (!action) return;
            if (action.matches('.codicon-collapse-all')) arm('collapseAll');
            else if (action.matches('.codicon-new-file, .codicon-new-folder')) arm('create', 12000);
            else if (action.closest('.monaco-menu')) {
                const text = `${action.getAttribute('aria-label') || ''} ${action.textContent || ''}`.toLowerCase();
                if (/delete|move to trash/.test(text)) arm('delete', 10000);
                else if (/new file|new folder|paste|rename/.test(text)) arm('create', 12000);
                else if (/collapse/.test(text)) arm('collapseAll');
            }
        }
    }
    function onKey(event) {
        if (!(event.target instanceof Element) || !root?.contains(event.target)) return;
        const editing = event.target.closest('input, textarea');
        if (editing) {
            if (event.key === 'Enter') arm('edit', 3500);
            else if (event.key === 'Escape') arm('cancel');
            return;
        }
        if (['ArrowLeft', 'ArrowRight'].includes(event.key)) arm('structure');
        else if (['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) arm('navigate', 1000);
        else if (['Delete', 'Backspace'].includes(event.key)) arm('delete', 10000);
        else if (event.key === 'F2' || (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') arm('create', 12000);
    }
    function onScroll(event) {
        if (!root?.contains(event.target)) return;
        scrollUntil = now() + 160;
        if (now() < wheelUntil || now() >= intent.until || !intent.treeChange && intent.kind !== 'collapseAll') {
            for (const [node] of animations) if (node !== beam) cancel(node);
            for (const ghost of ghosts) ghost.remove();
            ghosts.clear();
        }
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => { scrollUntil = 0; schedule(); }, 170);
        schedule();
    }
    function detach() {
        clearMotion();
        treeObserver?.disconnect(); resizeObserver?.disconnect();
        layer?.remove(); previous.clear();
        root = rows = layer = beam = undefined;
        scrollOffset = undefined; draggingScrollbar = false;
        wasVisible = false; intent = { kind: '', until: 0 };
    }
    function attach(element) {
        detach(); root = element;
        rows = root.querySelector('.monaco-list-rows');
        if (!rows) { root = undefined; return; }
        layer = document.createElement('div'); layer.className = 'fx-explorer-layer';
        layer.inert = true; layer.setAttribute('aria-hidden', 'true');
        beam = document.createElement('div'); beam.className = 'fx-explorer-focus'; beam.hidden = true;
        layer.appendChild(beam); root.appendChild(layer);
        previous = read(); wasVisible = true;
        scrollOffset = rows.getBoundingClientRect().top - root.getBoundingClientRect().top;
        treeObserver = new MutationObserver(records => {
            if (records.some(record => !layer.contains(record.target) &&
                !(record.type === 'childList' && Array.from(record.addedNodes).every(node => node === layer) && !record.removedNodes.length))) schedule();
        });
        treeObserver.observe(root, { subtree: true, childList: true, characterData: true, attributes: true,
            attributeFilter: ['class', 'style', 'aria-expanded', 'aria-selected', 'aria-level', 'aria-label', 'data-index'] });
        resizeObserver = new ResizeObserver(() => { previous.clear(); wasVisible = false; schedule(); });
        resizeObserver.observe(root);
        focus(previous, true);
    }
    function discover() {
        if (disposed) return;
        if (root?.isConnected) return;
        const element = Array.from(document.querySelectorAll('.explorer-folders-view'))
            .find(node => !node.closest('.fx-panel-exit'));
        if (element) attach(element);
    }
    discovery = new MutationObserver(() => {
        if (root && !root.isConnected) detach();
        if (!root) discover();
    });
    discovery.observe(document.documentElement, { subtree: true, childList: true });
    document.addEventListener('pointerdown', onPointer, { capture: true, passive: true, signal: controller.signal });
    for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => {
        if (draggingScrollbar) { draggingScrollbar = false; if (root) onScroll({ target: root }); }
    }, { capture: true, passive: true, signal: controller.signal });
    document.addEventListener('keydown', onKey, { capture: true, signal: controller.signal });
    document.addEventListener('scroll', onScroll, { capture: true, passive: true, signal: controller.signal });
    document.addEventListener('wheel', event => {
        if (root?.contains(event.target)) { wheelUntil = now() + 250; onScroll(event); }
    }, { capture: true, passive: true, signal: controller.signal });
    for (const media of [reduced, forced]) media.addEventListener('change', () => { clearMotion(); schedule(); }, { signal: controller.signal });
    window.__vscodeFXExplorer = { dispose() {
        disposed = true; controller.abort(); discovery.disconnect(); detach();
        clearTimeout(scrollTimer);
        if (frame !== undefined) cancelAnimationFrame(frame);
        delete window.__vscodeFXExplorer;
    } };
    discover();
})();
