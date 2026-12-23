/** Outlines elements on the canvas while their suggestion is hovered or focused. */

const ID = "rune-quality-highlight";

export function highlight(nodeIds: readonly string[]) {
  const selector = nodeIds
    .flatMap((id) => [`[data-rune-id="${CSS.escape(id)}"]`, `[data-rune-part="${CSS.escape(id)}"]`])
    .join(",");
  for (const frame of document.querySelectorAll<HTMLIFrameElement>(
    'iframe:not([aria-hidden="true"])',
  )) {
    const doc = frame.contentDocument;
    if (!doc) continue;
    doc.getElementById(ID)?.remove();
    if (!selector) continue;
    const style = doc.createElement("style");
    style.id = ID;
    style.textContent = `${selector}{outline:3px solid #0a84ff !important;outline-offset:2px !important}`;
    doc.head.append(style);
  }
}
