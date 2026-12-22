import type { RuneNode } from "@rune/document";
import { describe, expect, it, vi } from "vitest";
import { beginInlineEdit, editableText, readEditedText, sanitizePlainText } from "./inline-edit.ts";

describe("sanitizePlainText", () => {
  it("strips markup and control characters", () => {
    expect(sanitizePlainText("Hello <b>world</b><script>x</script>", "text")).toBe("Hello worldx");
    expect(sanitizePlainText("a\u0000b\u0007c", "heading")).toBe("abc");
    expect(sanitizePlainText("1 < 2 and 3 > 2", "text")).toBe("1 < 2 and 3 > 2");
  });
  it("collapses newlines for single-line nodes", () => {
    expect(sanitizePlainText("  one\ntwo\r\nthree  ", "heading")).toBe("one two three");
    expect(sanitizePlainText("a\n\nb", "button")).toBe("a b");
    expect(sanitizePlainText("x\ny", "link")).toBe("x y");
  });
  it("keeps line breaks in text blocks but limits blank runs and edges", () => {
    expect(sanitizePlainText("\none\r\ntwo\n\n\n\nthree\n", "text")).toBe("one\ntwo\n\nthree");
  });
  it("truncates to the schema limits", () => {
    expect(sanitizePlainText("x".repeat(900), "heading")).toHaveLength(500);
    expect(sanitizePlainText("x".repeat(900), "button")).toHaveLength(200);
    expect(sanitizePlainText("x".repeat(20000), "text")).toHaveLength(10000);
  });
});

describe("editableText", () => {
  const node = (type: string, props: Record<string, unknown>) =>
    ({
      id: "n",
      type,
      props,
      children: [],
      parentId: "r",
      style: { base: {} },
    }) as unknown as RuneNode;
  it("uses the right prop key per node type", () => {
    expect(editableText(node("text", { text: "t" }))).toEqual({ key: "text", value: "t" });
    expect(editableText(node("heading", { text: "h", level: 2 }))).toEqual({
      key: "text",
      value: "h",
    });
    expect(editableText(node("link", { text: "l", href: "#" }))).toEqual({
      key: "text",
      value: "l",
    });
    expect(editableText(node("button", { label: "b" }))).toEqual({ key: "label", value: "b" });
    expect(editableText(node("image", { assetId: null }))).toBeNull();
    expect(editableText(node("section", {}))).toBeNull();
  });
});

describe("readEditedText", () => {
  it("reads br and block children as line breaks", () => {
    const el = document.createElement("div");
    el.innerHTML = "one<br>two<div>three</div><p>four</p>";
    expect(readEditedText(el)).toBe("one\ntwo\nthree\nfour");
  });
});

function mount(text: string, tag = "p") {
  const el = document.createElement(tag);
  el.append(document.createTextNode(text));
  document.body.append(el);
  return el;
}
const keydown = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));

describe("beginInlineEdit", () => {
  it("makes only that element editable and commits plain text on Enter (single line)", () => {
    const el = mount("Hello", "h2");
    const other = mount("Other");
    const onCommit = vi.fn();
    const onEnd = vi.fn();
    beginInlineEdit({ el, type: "heading", onCommit, onEnd });
    expect(el.getAttribute("contenteditable")).toMatch(/plaintext-only|true/);
    expect(other.hasAttribute("contenteditable")).toBe(false);

    const original = el.firstChild;
    el.append(document.createElement("b"));
    el.lastChild?.appendChild(document.createTextNode(" <i>there</i>\nline"));
    keydown(el, "Enter");
    expect(onCommit).toHaveBeenCalledExactlyOnceWith("Hello there line");
    expect(onEnd).toHaveBeenCalledOnce();
    // The original React-owned text node is back, and editing attributes are gone.
    expect(el.childNodes).toHaveLength(1);
    expect(el.firstChild).toBe(original);
    expect(el.hasAttribute("contenteditable")).toBe(false);
    expect(el.hasAttribute("data-rune-editing")).toBe(false);
    el.remove();
    other.remove();
  });

  it("Escape cancels and restores the original text", () => {
    const el = mount("Keep me");
    const onCommit = vi.fn();
    beginInlineEdit({ el, type: "text", onCommit, onEnd: () => {} });
    (el.firstChild as Text).data = "changed";
    keydown(el, "Escape");
    expect(onCommit).not.toHaveBeenCalled();
    expect(el.textContent).toBe("Keep me");
    el.remove();
  });

  it("text blocks keep Enter for line breaks and commit on blur", () => {
    const el = mount("Para");
    const onCommit = vi.fn();
    beginInlineEdit({ el, type: "text", onCommit, onEnd: () => {} });
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    el.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    (el.firstChild as Text).data = "Para\nmore";
    el.dispatchEvent(new FocusEvent("blur"));
    expect(onCommit).toHaveBeenCalledExactlyOnceWith("Para\nmore");
    el.remove();
  });

  it("does not let keystrokes reach editor-wide listeners while editing", () => {
    const el = mount("x");
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    beginInlineEdit({ el, type: "text", onCommit: () => {}, onEnd: () => {} });
    keydown(el, "Delete");
    keydown(el, "z", { ctrlKey: true });
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener("keydown", outer);
    el.remove();
  });

  it("end(false) is idempotent", () => {
    const el = mount("x");
    const onEnd = vi.fn();
    const h = beginInlineEdit({ el, type: "text", onCommit: () => {}, onEnd });
    h.end(false);
    h.end(true);
    expect(onEnd).toHaveBeenCalledOnce();
    el.remove();
  });
});
