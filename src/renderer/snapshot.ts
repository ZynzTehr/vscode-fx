import { RectBox } from "./types";

const STRIPPED_ELEMENTS =
  "input, textarea, iframe, webview, script, style, link, object, embed, audio, video";

export interface ElementSnapshot {
  clone: HTMLElement;
  rect: RectBox;
  scrolls: Array<[HTMLElement, number, number]>;
  color: string;
  font: string;
  editorClass?: string;
  editorStyle?: string;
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
  options?: { includeEditorContext?: boolean }
): ElementSnapshot | null {
  if (!rect) return null;
  const clone = node.cloneNode(true) as HTMLElement;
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
  const scrolls: Array<[HTMLElement, number, number]> = [];
  clone.querySelectorAll(".monaco-scrollable-element").forEach((el, index) => {
    const original = originalScrolls[index] as HTMLElement | undefined;
    if (original) {
      scrolls.push([el as HTMLElement, original.scrollLeft || 0, original.scrollTop || 0]);
    }
  });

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
