/* VS Code FX — terminal sessions, split panes, breadcrumbs, and find selection.
   Animate paint only: native commands, focus, terminal sizing and layout never wait. */
(() => {
    window.__vscodeFXWorkbench?.dispose();
    const controller = new AbortController();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const contrast = matchMedia('(forced-colors: active)');
    const terminals = new Map(), editors = new Map(), labels = new Map(), breadcrumbs = new Map(), matches = new Map();
    const animations = new Map(), ghosts = new Set(), timers = new Set();
    let workbench, observer, frame, disposed = false, initialized = false, scrollUntil = 0;
    let terminalDirty = true, workspaceDirty = true, labelsDirty = true, findDirty = true;
    let lastGroups = [], lastTerminalCount = 0, lastFocus = null, findIntentUntil = 0, newSessionUntil = 0;

    const now = () => performance.now();
    const enabled = feature => !disposed && !reduced.matches && !contrast.matches &&
        !workbench?.matches('.hc-black, .hc-light') && document.body?.classList.contains(`fx-${feature}-motion`);
    const duration = () => Math.max(100, Math.min(650, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fx-workbench-duration')) || 260));
    const later = (fn, delay) => {
        const id = setTimeout(() => { timers.delete(id); if (!disposed) fn(); }, delay);
        timers.add(id); return id;
    };
    function rectOf(node) {
        if (!node?.isConnected) return null;
        const r = node.getBoundingClientRect();
        return r.width > 1 && r.height > 1 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
    }
    function animate(node, frames, scale = 1, channel = 'motion', done) {
        let channels = animations.get(node);
        if (!channels) animations.set(node, channels = new Map());
        channels.get(channel)?.cancel();
        const animation = node.animate(frames, { duration: duration() * scale, easing: 'cubic-bezier(.2,.8,.2,1)' });
        channels.set(channel, animation);
        animation.onfinish = () => {
            if (channels.get(channel) !== animation) return;
            channels.delete(channel);
            if (!channels.size) animations.delete(node);
            done?.();
        };
        return animation;
    }
    function forget(node) {
        for (const animation of animations.get(node)?.values() || []) animation.cancel();
        animations.delete(node);
    }
    function removeGhost(node) { forget(node); ghosts.delete(node); node.remove(); }
    function clearPaint() {
        for (const channels of animations.values()) for (const animation of channels.values()) animation.cancel();
        animations.clear();
        for (const ghost of ghosts) ghost.remove();
        ghosts.clear();
    }
    function snapshot(node, rect = rectOf(node)) {
        if (!rect) return null;
        const clone = node.cloneNode(true);
        // Clones are visual only; never instantiate embedded apps or copy editable input.
        for (const item of clone.querySelectorAll('iframe, webview, script, style, link, audio, video, object, embed, input, textarea')) item.remove();
        for (const item of [clone, ...clone.querySelectorAll('*')]) {
            if (item.localName.includes('-')) { item.remove(); continue; }
            for (const attr of Array.from(item.attributes)) {
                if (attr.name === 'id' || attr.name === 'autofocus' || attr.name.startsWith('on')) item.removeAttribute(attr.name);
            }
        }
        const originalCanvases = node.querySelectorAll('canvas');
        clone.querySelectorAll('canvas').forEach((canvas, i) => {
            try { canvas.getContext('2d')?.drawImage(originalCanvases[i], 0, 0); } catch { /* WebGL may discard its drawing buffer. */ }
        });
        const originals = node.querySelectorAll('.monaco-scrollable-element');
        const scrolls = Array.from(clone.querySelectorAll('.monaco-scrollable-element'), (item, i) => [item, originals[i]?.scrollLeft || 0, originals[i]?.scrollTop || 0]);
        const style = getComputedStyle(node);
        return { clone, rect, scrolls, color: style.color, font: style.font };
    }
    function surface(saved, className = '') {
        if (!saved) return null;
        const ghost = document.createElement('div');
        ghost.className = `${workbench.className} fx-motion-ghost ${className}`;
        ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
        ghost.style.cssText = workbench.style.cssText;
        const r = saved.rect;
        Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
            color: saved.color, font: saved.font, zIndex: '10001', margin: '0' });
        saved.clone.style.cssText += `;position:absolute!important;left:0!important;top:0!important;width:${r.width}px!important;height:${r.height}px!important;margin:0!important;`;
        ghost.appendChild(saved.clone); document.body.appendChild(ghost); ghosts.add(ghost);
        for (const [node, left, top] of saved.scrolls) { node.scrollLeft = left; node.scrollTop = top; }
        return ghost;
    }
    function exit(saved, direction = 1, targetRect) {
        const ghost = surface(saved);
        if (!ghost) return;
        const r = saved.rect;
        const end = targetRect ? { transform: `translate(${targetRect.left - r.left}px, ${targetRect.top - r.top}px)`,
            width: `${targetRect.width}px`, height: `${targetRect.height}px`, opacity: 0 } :
            { transform: `translateX(${direction * -14}px)`, opacity: 0, clipPath: 'inset(0 6% 0 6%)' };
        animate(ghost, [{ transform: 'translate(0, 0)', opacity: 1, width: `${r.width}px`, height: `${r.height}px`, clipPath: 'inset(0)' }, end], 1, 'motion', () => removeGhost(ghost));
    }
    function enter(node, direction = 1) {
        animate(node, [{ opacity: 0, transform: `translateX(${direction * 14}px)`, clipPath: 'inset(0 5% 0 5%)' },
            { opacity: 1, transform: 'translateX(0)', clipPath: 'inset(0)' }]);
    }
    function edge(node, color = 'var(--fx-accent)', sweep = false) {
        const r = rectOf(node);
        if (!r) return;
        const layer = document.createElement('div');
        layer.className = `${workbench.className} fx-motion-ghost fx-terminal-signal${sweep ? ' fx-terminal-sweep' : ''}`;
        layer.inert = true; layer.setAttribute('aria-hidden', 'true');
        Object.assign(layer.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: '10002' });
        layer.style.setProperty('--fx-signal', color);
        document.body.appendChild(layer); ghosts.add(layer);
        animate(layer, sweep ? [{ opacity: 0, backgroundPosition: '-150% 0' }, { opacity: .8, offset: .25 }, { opacity: 0, backgroundPosition: '250% 0' }] :
            [{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 0 }], sweep ? 1.6 : 1.8, 'signal', () => removeGhost(layer));
    }
    function divider(node, closing = false, r = rectOf(node), neighbor) {
        if (!r) return;
        const parent = node.closest('.terminal-group') || node.closest('.part.editor');
        const area = parent && rectOf(parent);
        const horizontal = area && r.width > area.width * .8;
        const line = document.createElement('div');
        line.className = `${workbench.className} fx-motion-ghost fx-split-divider`;
        line.inert = true; line.setAttribute('aria-hidden', 'true');
        const left = closing && !horizontal && neighbor?.left > r.left ? r.left + r.width : r.left;
        const top = closing && horizontal && neighbor?.top > r.top ? r.top + r.height : r.top;
        Object.assign(line.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: horizontal ? `${r.width}px` : '1px', height: horizontal ? '1px' : `${r.height}px`, zIndex: '10003' });
        document.body.appendChild(line); ghosts.add(line);
        const frames = [{ opacity: 0, transform: horizontal ? 'scaleX(0)' : 'scaleY(0)' }, { opacity: .9, transform: 'scale(1)' }];
        animate(line, closing ? frames.reverse() : [...frames, { opacity: 0, transform: 'scale(1)' }], 1, 'divider', () => removeGhost(line));
    }
    function attachShell(state) {
        const raw = state.node.xterm;
        if (!raw?.parser?.registerOscHandler || state.raw === raw) return;
        for (const subscription of state.subscriptions || []) subscription.dispose();
        state.raw = raw; state.subscriptions = []; state.running = new Set();
        // The public xterm parser API uses false to pass the sequence to VS Code.
        // Require C -> D on the same protocol: restored history cannot flash a result.
        for (const protocol of [633, 133]) state.subscriptions.push(raw.parser.registerOscHandler(protocol, data => {
            const [command, code] = data.split(';');
            if (command === 'C') state.running.add(protocol);
            if (command === 'D' && state.running.delete(protocol) && enabled('terminal')) {
                const color = /^-?\d+$/.test(code || '') ? Number(code) === 0 ?
                    'var(--vscode-terminalCommandDecoration-successBackground, #73c991)' :
                    'var(--vscode-terminalCommandDecoration-errorBackground, #f48771)' : 'var(--fx-accent)';
                // Completion for a hidden/background session must not flash another session.
                edge(state.node, color);
            }
            return false;
        }));
    }
    function updateTerminals() {
        const nodes = Array.from(workbench.querySelectorAll('.terminal-wrapper'));
        const visible = nodes.filter(node => rectOf(node));
        const groups = [...new Set(visible.map(node => node.closest('.terminal-group') || node.closest('.terminal-editor') || node))];
        const switching = initialized && lastGroups.length && groups.length && !groups.some(group => lastGroups.includes(group));
        const newCount = nodes.filter(node => !terminals.has(node)).length;
        if (initialized && newCount) newSessionUntil = now() + 800;
        const direction = switching && groups[0].compareDocumentPosition(lastGroups[0]) & 4 ? -1 : 1;
        const active = enabled('terminal');
        // Remove a previous visual copy before starting another rapid switch/split.
        if (active && (switching || nodes.length !== lastTerminalCount)) clearPaint();
        for (const [node, state] of terminals) {
            if (nodes.includes(node)) continue;
            if (active && initialized && visible.length && state.rect && !switching) {
                exit(state.saved); divider(visible[0], true, state.rect, terminals.get(visible[0])?.rect);
            }
            forget(node);
            for (const subscription of state.subscriptions || []) subscription.dispose();
            terminals.delete(node);
        }
        for (const node of nodes) {
            let state = terminals.get(node);
            const r = rectOf(node), isNew = !state;
            if (!state) { state = { node }; terminals.set(node, state); }
            attachShell(state);
            if (active && initialized) {
                if (switching && state.rect && !r) exit(snapshot(node, state.rect) || state.saved, direction);
                if (r && (switching || isNew && visible.length > 0)) {
                    enter(node, direction);
                    if (isNew) { edge(node); if (visible.length > 1) divider(node); }
                } else if (r && state.rect && nodes.length !== lastTerminalCount && state.saved) {
                    exit(state.saved, 1, r);
                }
            }
            state.rect = r;
            if (active && r && (isNew || switching || nodes.length !== lastTerminalCount)) state.saved = snapshot(node, r);
        }
        lastGroups = groups; lastTerminalCount = nodes.length;
        updateLabels(newCount > 0 && initialized);
    }
    function updateLabels(newSession = false) {
        newSession ||= now() < newSessionUntil;
        const nodes = Array.from(workbench.querySelectorAll('.terminal-tabs-entry, .single-terminal-tab'));
        for (const [node] of labels) if (!nodes.includes(node)) { forget(node); labels.delete(node); }
        for (const node of nodes) {
            const label = node.querySelector('.label-name') || node.querySelector('.monaco-icon-name-container') || (node.matches('.single-terminal-tab') ? node : null);
            if (!label || node.querySelector('input')) continue;
            const title = label.textContent;
            const index = node.closest('.monaco-list-row')?.getAttribute('data-index');
            const previous = labels.get(node);
            if (enabled('terminal') && initialized && now() > scrollUntil) {
                if (newSession && (!previous || previous.pending)) {
                    animate(node, [{ opacity: 0, transform: 'translateX(12px)', filter: 'brightness(1.6)' }, { opacity: 1, transform: 'translateX(0)', filter: 'brightness(1)' }]);
                } else if (previous && previous.index === index && previous.title !== title && rectOf(label)) {
                    const old = surface(previous.saved && { ...previous.saved, rect: rectOf(label) }, 'fx-terminal-title-exit');
                    if (old) animate(old, [{ opacity: 1 }, { opacity: 0 }], .75, 'title', () => removeGhost(old));
                    animate(label, [{ opacity: 0 }, { opacity: 1 }], .85, 'title');
                }
            }
            labels.set(node, { title, index, pending: initialized && !newSession && (!previous || previous.pending),
                saved: previous?.title === title && previous?.index === index ? previous.saved : snapshot(label) });
        }
    }
    function updateEditors() {
        const nodes = Array.from(workbench.querySelectorAll('.editor-group-container'));
        const structural = initialized && (nodes.length !== editors.size || nodes.some(node => !editors.has(node)));
        const active = enabled('workspace');
        if (structural && active) {
            clearPaint();
            for (const [node, state] of editors) {
                if (!nodes.includes(node)) {
                    exit(state.saved); forget(node);
                    if (nodes[0]) divider(nodes[0], true, state.rect, editors.get(nodes[0])?.rect);
                }
                else if (state.saved && rectOf(node)) exit(state.saved, 1, rectOf(node));
            }
            for (const node of nodes) if (!editors.has(node)) { enter(node); divider(node); }
        }
        for (const [node] of editors) if (!nodes.includes(node)) editors.delete(node);
        for (const node of nodes) {
            let state = editors.get(node);
            if (!state) { state = {}; editors.set(node, state); }
            state.rect = rectOf(node);
            if (active && (!state.saved || structural)) state.saved = snapshot(node);
        }
        updateBreadcrumbs();
    }
    function updateBreadcrumbs() {
        const nodes = Array.from(workbench.querySelectorAll('.breadcrumbs-control'));
        for (const [node] of breadcrumbs) if (!nodes.includes(node)) breadcrumbs.delete(node);
        for (const node of nodes) {
            const items = Array.from(node.querySelectorAll('.monaco-breadcrumb-item'));
            const path = items.map(item => item.textContent);
            const previous = breadcrumbs.get(node);
            if (enabled('workspace') && previous) {
                let changed = path.findIndex((name, i) => name !== previous[i]);
                if (changed < 0 && path.length && path.length !== previous.length) changed = path.length - 1;
                if (changed >= 0) items.slice(changed).forEach((item, i) => animate(item,
                    [{ opacity: 0, transform: `translateX(${6 + Math.min(i, 3) * 2}px)` }, { opacity: 1, transform: 'translateX(0)' }], .85));
            }
            breadcrumbs.set(node, path);
        }
    }
    function updateFind() {
        for (const [editor] of matches) if (!editor.isConnected) matches.delete(editor);
        for (const editor of workbench.querySelectorAll('.monaco-editor')) {
            const nodes = Array.from(editor.querySelectorAll('.currentFindMatch'));
            // Monaco moves the entire overlay when scrolling; local coordinates stay stable.
            const key = nodes.map(node => `${node.style.top}|${node.style.left}|${node.style.width}|${node.style.height}|${node.parentElement?.style.top}`).join(';');
            const previous = matches.get(editor);
            if (initialized && enabled('workspace') && nodes.length && previous !== key && (now() > scrollUntil || now() < findIntentUntil)) {
                for (const node of nodes) animate(node, [
                    { boxShadow: '0 0 0 0 var(--fx-accent)', filter: 'brightness(1.3)' },
                    { boxShadow: '0 0 0 5px transparent', filter: 'brightness(1)' },
                ], 1.15, 'find');
            }
            matches.set(editor, key);
        }
    }
    function update() {
        frame = undefined;
        if (disposed || !workbench?.isConnected) return;
        if (terminalDirty) updateTerminals();
        else if (labelsDirty) updateLabels();
        if (workspaceDirty) updateEditors();
        if (findDirty) updateFind();
        terminalDirty = workspaceDirty = labelsDirty = findDirty = false;
        initialized = true;
    }
    function schedule() { if (frame === undefined) frame = requestAnimationFrame(update); }
    function relevant(records) {
        for (const record of records) {
            const target = record.target instanceof Element ? record.target : record.target.parentElement;
            if (!target || target.closest('.fx-motion-ghost, .fx-panel-exit, .fx-explorer-layer')) continue;
            if (target === workbench && workbench.matches('.hc-black, .hc-light')) clearPaint();
            // Terminal output and virtualized Explorer rows are high-volume. Their
            // contents cannot change pane membership, labels or editor find results.
            if (target.closest('.xterm, .explorer-folders-view')) continue;
            if (target.closest('.terminal-tabs-entry, .single-terminal-tab')) labelsDirty = true;
            if (target.closest('.breadcrumbs-control')) workspaceDirty = true;
            if (target.closest('.currentFindMatch') || target.matches('.view-overlays') ||
                target.parentElement?.matches('.view-overlays') && target.querySelector('.currentFindMatch')) findDirty = true;
            if (target.matches('.terminal-group, .terminal-groups-container, .terminal-split-pane, .terminal-wrapper, .terminal-xterm-host, .terminal-editor')) terminalDirty = true;
            if (record.type === 'childList') {
                for (const node of [...record.addedNodes, ...record.removedNodes]) {
                    if (!(node instanceof Element) || node.closest('.fx-motion-ghost')) continue;
                    if (node.matches('.terminal-wrapper, .terminal-group, .terminal-split-pane') || node.querySelector('.terminal-wrapper')) terminalDirty = true;
                    if (node.matches('.terminal-tabs-entry, .single-terminal-tab') || node.querySelector('.terminal-tabs-entry, .single-terminal-tab')) labelsDirty = true;
                    if (node.matches('.editor-group-container, .breadcrumbs-control') || node.querySelector('.editor-group-container, .breadcrumbs-control')) workspaceDirty = true;
                    if (node.matches('.currentFindMatch') || node.querySelector('.currentFindMatch')) findDirty = true;
                }
            }
        }
        if (terminalDirty || workspaceDirty || labelsDirty || findDirty) schedule();
    }
    function capture(event) {
        if (!(event.target instanceof Element)) return;
        if (event.type === 'keydown' && (event.key === 'F3' || event.key === 'Enter' && event.target.closest('.find-widget')) ||
            event.type === 'pointerdown' && event.target.closest('.find-widget')) findIntentUntil = now() + 1000;
        if (event.type === 'pointerdown' && event.target.closest('.scrollbar')) scrollUntil = now() + 1000;
        if (event.type === 'keydown') {
            if (!(event.metaKey || event.ctrlKey) || !['w', '\\', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'pagedown', 'pageup'].includes(event.key.toLowerCase())) return;
        } else if (!event.target.closest('.action-label, .terminal-tabs-entry, .tab')) return;
        // Capture once before a native close/split/switch, never on typing/output.
        for (const state of terminals.values()) if (enabled('terminal') && state.rect) state.saved = snapshot(state.node);
        for (const [node, state] of editors) if (enabled('workspace') && state.rect) state.saved = snapshot(node);
        // Refresh geometry after native layout settles, without animating divider drags.
        later(() => {
            for (const state of terminals.values()) if (enabled('terminal') && rectOf(state.node)) { state.rect = rectOf(state.node); state.saved = snapshot(state.node); }
            for (const [node, state] of editors) if (enabled('workspace') && rectOf(node)) { state.rect = rectOf(node); state.saved = snapshot(node); }
        }, duration() + 80);
    }
    function focus(event) {
        const node = event.target instanceof Element && event.target.closest('.terminal-wrapper');
        if (node && node !== lastFocus && enabled('terminal')) edge(node, 'var(--fx-accent)', true);
        lastFocus = node || null;
    }
    function start() {
        if (disposed) return;
        workbench = document.querySelector('.monaco-workbench');
        if (!workbench) { frame = requestAnimationFrame(start); return; }
        frame = undefined; update();
        observer = new MutationObserver(relevant);
        observer.observe(workbench, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'data-index'] });
        const options = { capture: true, signal: controller.signal };
        document.addEventListener('pointerdown', capture, options);
        document.addEventListener('keydown', capture, options);
        document.addEventListener('focusin', focus, options);
        document.addEventListener('scroll', event => {
            if (event.target instanceof Element && event.target.closest('.tabs-list, .monaco-editor')) scrollUntil = now() + 500;
        }, options);
        document.addEventListener('wheel', event => {
            if (event.target instanceof Element && event.target.closest('.monaco-editor, .tabs-list')) scrollUntil = now() + 500;
        }, { ...options, passive: true });
        for (const media of [reduced, contrast]) media.addEventListener('change', () => { if (media.matches) clearPaint(); }, { signal: controller.signal });
        // Some restored terminals attach their xterm instance after their wrapper.
        let retries = 0;
        const attach = () => {
            for (const state of terminals.values()) attachShell(state);
            if (++retries < 20 && Array.from(terminals.values()).some(state => !state.raw)) later(attach, 250);
        };
        later(attach, 250);
    }
    const api = { dispose() {
        disposed = true; controller.abort(); observer?.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
        for (const timer of timers) clearTimeout(timer);
        timers.clear(); clearPaint();
        for (const state of terminals.values()) for (const subscription of state.subscriptions || []) subscription.dispose();
        terminals.clear(); editors.clear(); labels.clear(); breadcrumbs.clear(); matches.clear();
        if (window.__vscodeFXWorkbench === api) delete window.__vscodeFXWorkbench;
    } };
    window.__vscodeFXWorkbench = api;
    start();
})();
