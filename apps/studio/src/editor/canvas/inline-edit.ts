import { MAX_TEXT, type NodeType, type RuneNode } from "@rune/document";
import { contentKey, contentOf } from "../node-meta.tsx";

/** Pure text rules + the DOM controller for editing one canvas element in place. */

const TAG_RE = /<\/?[a-z][^<>]*>/gi;
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** Schema limits (see @rune/document schema/nodes.ts). */
const MAX_LENGTH: Partial<Record<NodeType, number>> = {
  text: MAX_TEXT,
  heading: 500,
  button: 200,
  link: 500,
};

/** Heading, button and link are one line; Enter commits. Text blocks may contain line breaks. */
export const isSingleLine = (type: NodeType): boolean => type !== "text";

export function sanitizePlainText(raw: string, type: NodeType): string {
  let text = raw.replace(/\r\n?/g, "\n").replace(TAG_RE, "").replace(CONTROL_RE, "");
  if (text.includes(" ")) text = text.replaceAll(" ", " ");
  if (isSingleLine(type)) text = text.replace(/\s*\n\s*/g, " ").trim();
  else text = text.replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
  const max = MAX_LENGTH[type];
  return max !== undefined && text.length > max ? text.slice(0, max) : text;
}

/** The prop to edit and its current value, or null for nodes without editable text. */
export function editableText(node: RuneNode): { key: "text" | "label"; value: string } | null {
  const key = contentKey(node);
  return key ? { key, value: contentOf(node) } : null;
}

/** Read text out of an edited element without relying on innerText (absent in jsdom). */
export function readEditedText(root: Node): string {
  let out = "";
  const walk = (n: Node, top: boolean) => {
    if (n.nodeType === 3) {
      out += n.nodeValue ?? "";
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    // A button's icon sits inside the element but is not part of its words.
    if (!top && el.getAttribute("aria-hidden") === "true") return;
    if (el.tagName === "BR") {
      out += "\n";
      return;
    }
    const block = !top && (/^(DIV|P|LI)$/.test(el.tagName) || el.classList.contains("rl"));
    if (block && out !== "" && !out.endsWith("\n")) out += "\n";
    for (const c of Array.from(el.childNodes)) walk(c, false);
  };
  walk(root, true);
  return out;
}

export interface InlineEditOptions {
  el: HTMLElement;
  type: NodeType;
  /** Marks words that the browser does not know, in the language of the frame. */
  spelling?: boolean;
  /** Called once with the sanitised text when the edit is committed (Enter, blur). */
  onCommit(text: string): void;
  /** Called once after the edit ends, however it ended. */
  onEnd(): void;
}

export interface InlineEditHandle {
  /** Ends the edit: commit applies the text, otherwise the original content is restored. */
  end(commit: boolean): void;
}

function insertPlain(doc: Document, text: string) {
  if (typeof doc.execCommand === "function" && doc.execCommand("insertText", false, text)) return;
  const sel = doc.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const node = doc.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Make exactly this element editable. The page document runs under a script-blocking CSP, so all
 * listeners live here in the parent. Plain text only: paste and drop are intercepted.
 */
export function beginInlineEdit(options: InlineEditOptions): InlineEditHandle {
  const { el, type } = options;
  const doc = el.ownerDocument;
  const single = isSingleLine(type);
  // Remember the exact nodes React rendered so they can be put back untouched.
  const originals = Array.from(el.childNodes).map((n) => ({
    node: n,
    data: n.nodeType === 3 ? (n.nodeValue ?? "") : null,
  }));
  const hadContentEditable = el.getAttribute("contenteditable");
  const icons = Array.from(el.children).filter((c) => c.getAttribute("aria-hidden") === "true");
  for (const icon of icons) icon.setAttribute("contenteditable", "false");
  let done = false;

  el.setAttribute("contenteditable", "plaintext-only");
  // Browsers without plaintext-only ignore the value; fall back to true (paste is sanitised below).
  if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
  const hadSpellcheck = el.getAttribute("spellcheck");
  el.setAttribute("spellcheck", String(options.spelling ?? false));
  el.setAttribute("data-rune-editing", "");
  el.focus({ preventScroll: true });
  const sel = doc.getSelection();
  if (sel) {
    const range = doc.createRange();
    // With an icon, select the words only, so typing does not replace the icon.
    const words = icons.length > 0 && Array.from(el.childNodes).find((n) => n.nodeType === 3);
    range.selectNodeContents(words || el);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  const restore = () => {
    el.replaceChildren(...originals.map((o) => o.node));
    for (const o of originals) if (o.data !== null) o.node.nodeValue = o.data;
    for (const icon of icons) icon.removeAttribute("contenteditable");
  };

  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    const text = commit ? sanitizePlainText(readEditedText(el), type) : null;
    cleanup();
    restore();
    if (hadContentEditable === null) el.removeAttribute("contenteditable");
    else el.setAttribute("contenteditable", hadContentEditable);
    if (hadSpellcheck === null) el.removeAttribute("spellcheck");
    else el.setAttribute("spellcheck", hadSpellcheck);
    el.removeAttribute("data-rune-editing");
    doc.getSelection()?.removeAllRanges();
    if (text !== null) options.onCommit(text);
    options.onEnd();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      finish(true);
    } else if (e.key === "Enter" && (single || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      finish(true);
    } else if (e.key === " " && el.tagName === "BUTTON") {
      // A <button> swallows Space as a click; type the space ourselves.
      e.preventDefault();
      insertPlain(doc, " ");
    }
  };
  const onBeforeInput = (e: InputEvent) => {
    if (single && e.inputType === "insertParagraph") e.preventDefault();
  };
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const raw = e.clipboardData?.getData("text/plain") ?? "";
    insertPlain(doc, sanitizePlainText(raw, type) || "");
  };
  const stop = (e: Event) => e.preventDefault();
  const onBlur = () => finish(true);
  const stopClick = (e: Event) => e.stopPropagation();

  el.addEventListener("keydown", onKeyDown);
  el.addEventListener("keyup", stopClick);
  el.addEventListener("beforeinput", onBeforeInput);
  el.addEventListener("paste", onPaste);
  el.addEventListener("drop", stop);
  el.addEventListener("blur", onBlur);
  function cleanup() {
    el.removeEventListener("keydown", onKeyDown);
    el.removeEventListener("keyup", stopClick);
    el.removeEventListener("beforeinput", onBeforeInput);
    el.removeEventListener("paste", onPaste);
    el.removeEventListener("drop", stop);
    el.removeEventListener("blur", onBlur);
  }

  return { end: finish };
}
