/* VS Code FX — file opening and open-tab crossfades.
   Track Monaco's file URI, not virtualized lines, language changes, or tab dirtiness. */
(() => {
    window.__vscodeFXEditorTransitions?.dispose();
    const controller = new AbortController();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const contrast = matchMedia('(forced-colors: active)');
    const groups = new Map(), animations = new Map(), layers = new Map();
    let workbench, observer, frame, disposed = false;
    const classes = () => document.body.classList;
    const enabled = () => !disposed && classes().contains('fx-editor-transitions') &&
        !reduced.matches && !contrast.matches && !workbench?.matches('.hc-black, .hc-light');
    const duration = () => Math.max(48, Math.min(750,
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fx-editor-duration')) || 200));
    function rect(node) {
        if (!node?.isConnected) return null;
        const r = node.getBoundingClientRect();
        return r.width > 1 && r.height > 1 ? r : null;
    }
    function clear(group) {
        for (const [node, entry] of animations) if (!group || entry.group === group) {
            entry.animation.cancel(); animations.delete(node);
        }
        for (const [node, owner] of layers) if (!group || owner === group) { node.remove(); layers.delete(node); }
    }
    function animate(node, frames, group, remove = false) {
        const animation = node.animate(frames, { duration: duration(), easing: 'cubic-bezier(.2,.8,.2,1)' });
        animations.set(node, { animation, group });
        animation.onfinish = () => {
            if (animations.get(node)?.animation !== animation) return;
            animations.delete(node);
            if (remove) { node.remove(); layers.delete(node); }
        };
    }
    function current(group) {
        // Only ordinary text editors: never animate embedded apps, diff panes, or terminals.
        for (const editor of group.querySelectorAll('.monaco-editor')) {
            if (editor.closest('.monaco-diff-editor, .side-by-side-editor')) continue;
            // VS Code versions put the URI on either the editor itself or its
            // internal view. querySelector does not include the editor root.
            const resource = editor.hasAttribute('data-uri') ? editor : editor.querySelector('[data-uri]');
            const key = resource?.getAttribute('data-uri');
            const view = resource === editor ? editor.querySelector('.overflow-guard') : resource;
            if (key && rect(view)) return { view, key };
        }
        return null;
    }
    function snapshot(view, key) {
        const r = rect(view);
        if (!r) return null;
        const clone = view.cloneNode(true);
        for (const item of clone.querySelectorAll('input, textarea, iframe, webview, script, style, link, object, embed, audio, video')) item.remove();
        for (const item of [clone, ...clone.querySelectorAll('*')]) {
            if (item.localName.includes('-')) { item.remove(); continue; }
            for (const attr of Array.from(item.attributes)) {
                if (attr.name === 'id' || attr.name === 'autofocus' || attr.name.startsWith('on')) item.removeAttribute(attr.name);
            }
        }
        const canvases = view.querySelectorAll('canvas');
        clone.querySelectorAll('canvas').forEach((canvas, i) => {
            try { canvas.getContext('2d')?.drawImage(canvases[i], 0, 0); } catch { /* Optional minimap paint. */ }
        });
        const originals = view.querySelectorAll('.monaco-scrollable-element');
        const scrolls = Array.from(clone.querySelectorAll('.monaco-scrollable-element'), (node, i) =>
            [node, originals[i]?.scrollLeft || 0, originals[i]?.scrollTop || 0]);
        const editor = view.closest('.monaco-editor');
        const style = getComputedStyle(view);
        return { clone, r, scrolls, key,
            editorClass: editor.className, editorStyle: editor.style.cssText,
            font: style.font, color: style.color };
    }
    function layer(group, r, extra = '') {
        const node = document.createElement('div');
        node.className = `${workbench.className} fx-editor-transition-layer ${extra}`;
        node.inert = true; node.setAttribute('aria-hidden', 'true');
        node.style.cssText = workbench.style.cssText;
        Object.assign(node.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        document.body.appendChild(node); layers.set(node, group);
        return node;
    }
    function transition(group, previous, next, switching) {
        clear(group);
        const style = switching ? classes().contains('fx-editor-crossfade') ? 'fade' : 'none' :
            ['slide', 'fade', 'zoom'].find(value => classes().contains(`fx-editor-open-${value}`)) || 'none';
        const r = rect(next.view);
        if (!r) return;
        const saved = previous.saved;
        const hasOutgoing = style !== 'none' && saved?.key === previous.key &&
            Math.abs(saved.r.width - r.width) < 2 && Math.abs(saved.r.height - r.height) < 2;
        if (hasOutgoing) {
            const old = layer(group, r);
            old.style.backgroundColor = 'var(--vscode-editor-background)';
            // Monaco scopes code paint to its editor ancestor. Keep that context
            // around the frozen viewport without copying a live editor instance.
            const editor = document.createElement('div');
            editor.className = saved.editorClass;
            editor.style.cssText = saved.editorStyle;
            Object.assign(editor.style, { position: 'relative', width: `${r.width}px`, height: `${r.height}px`, font: saved.font, color: saved.color });
            Object.assign(saved.clone.style, { position: 'absolute', left: '0px', top: '0px', width: `${r.width}px`, height: `${r.height}px`, margin: '0' });
            editor.appendChild(saved.clone); old.appendChild(editor);
            for (const [node, left, top] of saved.scrolls) { node.scrollLeft = left; node.scrollTop = top; }
            animate(old, [{ opacity: 1 }, { opacity: 0 }], group, true);
        }
        // With an outgoing surface, fading it over fully visible incoming code
        // gives a true crossfade without a dip to the editor background.
        if (style !== 'none' && !(style === 'fade' && hasOutgoing)) {
            const first = { opacity: 0 }, last = { opacity: 1 };
            if (style === 'slide') { first.transform = 'translateY(7px)'; last.transform = 'translateY(0)'; }
            if (style === 'zoom') { first.transform = 'scale(.988)'; last.transform = 'scale(1)'; }
            animate(next.view, [first, last], group);
        }
        if (classes().contains('fx-editor-sweep')) {
            const sweep = layer(group, r, 'fx-editor-accent-sweep');
            animate(sweep, [{ opacity: 0, backgroundPosition: '-55% 0' },
                { opacity: .35, offset: .3 }, { opacity: 0, backgroundPosition: '155% 0' }], group, true);
        }
    }
    function update() {
        frame = undefined;
        if (disposed || !workbench?.isConnected) return;
        const nodes = Array.from(workbench.querySelectorAll('.editor-group-container'));
        const structural = nodes.length !== groups.size || nodes.some(node => !groups.has(node));
        if (structural || !enabled()) clear(); // Split animations own structural changes.
        for (const [group] of groups) if (!nodes.includes(group)) groups.delete(group);
        for (const group of nodes) {
            const previous = groups.get(group);
            const next = current(group);
            const tabs = new Set(group.querySelectorAll('.tab'));
            const activeTab = group.querySelector('.tab.active');
            if (!next) {
                clear(group);
                // Model providers can detach the old viewport before an async
                // file load attaches the new one. Retain the navigation snapshot
                // through that gap, but never carry it through an embedded app.
                const loading = previous?.intent && Date.now() - previous.intent.time < 1500 &&
                    !group.querySelector('.monaco-diff-editor, .side-by-side-editor, iframe, webview');
                groups.set(group, loading ? previous : { key: null, tabs, activeTab });
                continue;
            }
            const changed = previous && previous.key !== next.key;
            if (changed && !structural && enabled()) {
                const switching = previous.intent && Date.now() - previous.intent.time < 1500 ? previous.intent.switching :
                    !!activeTab && previous.tabs.has(activeTab) && previous.activeTab !== activeTab;
                transition(group, previous, next, switching);
            }
            // Tab selection can update a frame before Monaco attaches its model.
            // Keep the outgoing tab membership until its URI actually changes.
            const pending = previous && !changed && activeTab !== previous.activeTab;
            groups.set(group, { ...next, tabs: pending ? previous.tabs : tabs,
                activeTab: pending ? previous.activeTab : activeTab,
                saved: changed || structural ? null : previous?.saved,
                intent: changed || structural ? null : previous?.intent });
        }
    }
    function schedule() { if (frame === undefined) frame = requestAnimationFrame(update); }
    function observe(records) {
        for (const record of records) {
            const target = record.target instanceof Element ? record.target : record.target.parentElement;
            if (!target || target.closest('.fx-editor-transition-layer, .fx-motion-ghost, .fx-panel-exit')) continue;
            if (target === document.body || target === workbench) { schedule(); continue; }
            if (!target.closest('.part.editor')) continue;
            // Editor painting must never retrigger motion. Discard stale snapshots after edits/scrolls.
            if (target.closest('.view-lines, .view-overlays')) {
                const state = groups.get(target.closest('.editor-group-container'));
                if (state && current(target.closest('.editor-group-container'))?.key === state.key) state.saved = null;
                continue;
            }
            if (record.type === 'attributes' && !['data-uri', 'class', 'aria-selected', 'data-resource-name'].includes(record.attributeName)) continue;
            if (record.type === 'childList' && target.closest('.monaco-editor') &&
                ![...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element &&
                    (node.hasAttribute('data-uri') || node.matches('.overflow-guard') || node.querySelector('[data-uri]')))) continue;
            schedule();
        }
    }
    function capture(event) {
        if (!(event.target instanceof Element)) return;
        if (event.type === 'pointerdown' && event.target.closest('.monaco-editor') ||
            event.type === 'keydown' && !(event.metaKey || event.ctrlKey || event.altKey) && event.target.closest('.monaco-editor')) {
            const group = event.target.closest('.editor-group-container');
            if (group) { clear(group); const state = groups.get(group); if (state) state.saved = null; }
            return;
        }
        if (event.type === 'keydown' && !(event.metaKey || event.ctrlKey || event.altKey) &&
            !['Enter', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        // Capture visible outgoing text immediately before navigation, not on each mutation.
        clear();
        if (enabled()) for (const [group, state] of groups) {
            const next = current(group);
            state.saved = next?.key === state.key ? snapshot(next.view, next.key) : null;
            const tab = event.target.closest('.tab');
            const key = event.key?.toLowerCase();
            const tabShortcut = event.type === 'keydown' && (event.ctrlKey || event.metaKey) &&
                ['tab', 'pageup', 'pagedown'].includes(key);
            state.intent = { time: Date.now(), switching: tabShortcut || !!tab && tab.closest('.editor-group-container') === group && tab !== state.activeTab };
        }
    }
    function start() {
        if (disposed) return;
        workbench = document.querySelector('.monaco-workbench');
        if (!workbench) { frame = requestAnimationFrame(start); return; }
        frame = undefined; update();
        observer = new MutationObserver(observe);
        observer.observe(workbench, { subtree: true, childList: true, attributes: true,
            attributeFilter: ['data-uri', 'class', 'aria-selected', 'data-resource-name'] });
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        const options = { capture: true, signal: controller.signal };
        document.addEventListener('pointerdown', capture, options);
        document.addEventListener('keydown', capture, options);
        for (const type of ['wheel', 'scroll', 'input']) document.addEventListener(type, event => {
            const group = event.target instanceof Element && event.target.closest('.editor-group-container');
            if (group) { clear(group); const state = groups.get(group); if (state) state.saved = null; }
        }, { ...options, passive: true });
        for (const media of [reduced, contrast]) media.addEventListener('change', () => {
            clear(); for (const state of groups.values()) state.saved = null;
        }, { signal: controller.signal });
    }
    const api = { dispose() {
        disposed = true; controller.abort(); observer?.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
        clear(); groups.clear();
        if (window.__vscodeFXEditorTransitions === api) delete window.__vscodeFXEditorTransitions;
    } };
    window.__vscodeFXEditorTransitions = api;
    start();
})();
