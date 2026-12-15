import { RectBox } from "./types";

const STRIPPED_ELEMENTS =
  "input, textarea, iframe, webview, script, style, link, object, embed, audio, video";

const HIDDEN_EDITOR_GROUP_OVERLAYS = [
  ".editor-group-watermark",
  ".editor-group-watermark-wrapper",
  ".antigravity-welcome-container",
  ".editor-group-container-toolbar",
].join(", ");

export interface PartContext {
  partClass: string;
  partStyle: string;
  contentClass?: string;
  contentStyle?: string;
}

export interface ElementSnapshot {
  clone: HTMLElement;
  rect: RectBox;
  scrolls: Array<[HTMLElement, number, number]>;
  color: string;
  font: string;
  editorClass?: string;
  editorStyle?: string;
  partContext?: PartContext;
}

/**
 * Sanitize a cloned DOM subtree so it is purely visual and inert:
 * removes interactive/embedded/executable elements, custom elements,
 * duplicate IDs, autofocus, and inline event handlers.
 */
export function sanitizeClone(root: HTMLElement): void {
  for (const item of Array.from(root.querySelectorAll(STRIPPED_ELEMENTS))) {
    item.remove();
  }
  const nodes: Element[] = [root, ...Array.from(root.querySelectorAll("*"))];
  for (const item of nodes) {
    if (item !== root && item.localName.includes("-")) {
      item.remove();
      continue;
    }
    for (const attr of Array.from(item.attributes)) {
      if (
        attr.name === "id" ||
        attr.name === "autofocus" ||
        attr.name.toLowerCase().startsWith("on")
      ) {
        item.removeAttribute(attr.name);
      }
    }
  }
}

/**
 * Capture a sanitized visual snapshot of an element using cloneNode(true),
 * preserving 2D canvas bitmaps and Monaco scroll positions without innerHTML.
 */
export function captureSnapshot(
  node: Element,
  rect: RectBox | null,
  options?: { includeEditorContext?: boolean; includePartContext?: boolean }
): ElementSnapshot | null {
  if (!rect) return null;
  const clone = node.cloneNode(true) as HTMLElement;

  // Identify hidden direct children while live and cloned child lists still match 1:1.
  const isNonEmptyEditorGroup =
    node.classList.contains("editor-group-container") && !node.classList.contains("empty");
  const hiddenClones: Element[] = [];
  const origChildren = Array.from(node.children);
  const cloneChildren = Array.from(clone.children);
  for (let i = 0; i < cloneChildren.length; i++) {
    const origChild = origChildren[i];
    const cloneChild = cloneChildren[i];
    if (!origChild || !cloneChild) continue;
    if (
      (isNonEmptyEditorGroup && origChild.matches(HIDDEN_EDITOR_GROUP_OVERLAYS)) ||
      getComputedStyle(origChild).display === "none"
    ) {
      hiddenClones.push(cloneChild);
    }
  }

  sanitizeClone(clone);

  const originalCanvases = node.querySelectorAll("canvas");
  clone.querySelectorAll("canvas").forEach((canvas, index) => {
    const source = originalCanvases[index];
    if (!source) return;
    try {
      (canvas as HTMLCanvasElement)
        .getContext("2d")
        ?.drawImage(source as HTMLCanvasElement, 0, 0);
    } catch {
      // WebGL canvases may discard their drawing buffer.
    }
  });

  const originalScrolls = node.querySelectorAll(".monaco-scrollable-element");
  let scrolls: Array<[HTMLElement, number, number]> = [];
  clone.querySelectorAll(".monaco-scrollable-element").forEach((el, index) => {
    const original = originalScrolls[index] as HTMLElement | undefined;
    if (original) {
      scrolls.push([el as HTMLElement, original.scrollLeft || 0, original.scrollTop || 0]);
    }
  });

  if (hiddenClones.length > 0) {
    for (const el of hiddenClones) el.remove();
    scrolls = scrolls.filter(([el]) => clone.contains(el));
  }

  const style = getComputedStyle(node);
  const result: ElementSnapshot = {
    clone,
    rect,
    scrolls,
    color: style.color || "",
    font: style.font || "",
  };

  if (options?.includeEditorContext) {
    const editor = node.closest(".monaco-editor") as HTMLElement | null;
    if (editor) {
      result.editorClass = editor.className;
      result.editorStyle = editor.style.cssText;
    }
  }

  if (options?.includePartContext) {
    const part = node.closest(".part") as HTMLElement | null;
    if (part && part !== node) {
      let content: HTMLElement | null = null;
      for (let cur = node.parentElement; cur && cur !== part; cur = cur.parentElement) {
        if (cur.parentElement === part && cur.classList.contains("content")) {
          content = cur as HTMLElement;
          break;
        }
      }
      result.partContext = {
        partClass: part.className,
        partStyle: part.style.cssText,
        ...(content
          ? { contentClass: content.className, contentStyle: content.style.cssText }
          : {}),
      };
    }
  }

  return result;
}

export function restoreScrolls(scrolls: ReadonlyArray<[HTMLElement, number, number]>): void {
  for (const [el, left, top] of scrolls) {
    el.scrollLeft = left;
    el.scrollTop = top;
  }
}

export function createInertOverlay(
  workbench: HTMLElement,
  className: string,
  rect: RectBox,
  zIndex?: string
): HTMLDivElement {
  const overlay = document.createElement("div");
  overlay.className = `${workbench.className} ${className}`.trim();
  overlay.inert = true;
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText = workbench.style.cssText;
  Object.assign(overlay.style, {
    position: "fixed",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: "0",
    ...(zIndex ? { zIndex } : {}),
  });
  return overlay;
}
