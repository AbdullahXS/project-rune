import type { RuneNode } from "@rune/document";
import { afterEach, describe, expect, it, vi } from "vitest";
import { second } from "../../second-window/window.ts";
import { beginRichEdit, type TextNode, type TextStep } from "./rich-edit.ts";

function open(text: string, props: Record<string, unknown> = {}, type = "text") {
  const el = document.createElement("p");
  el.tabIndex = 0;
  el.textContent = text;
  const child = el.firstChild;
  document.body.append(el);
  const onCommit = vi.fn<(steps: TextStep[]) => void>();
  const node = { id: "n", type, props: { text, level: 1, ...props } } as unknown as RuneNode;
  const edit = beginRichEdit({ el, node: node as TextNode, onCommit, onEnd: () => {} });
  const input = (inputType: string, data?: string) =>
    el.dispatchEvent(
      new InputEvent("beforeinput", {
        inputType,
        ...(data !== undefined && { data }),
        bubbles: true,
        cancelable: true,
      }),
    );
  return { el, child, edit, input, onCommit, steps: () => onCommit.mock.calls[0]?.[0] ?? [] };
}
afterEach(() => document.body.replaceChildren());

describe("editing formatted text", () => {
  it("marks unknown words only when asked, and takes the word chosen for one", () => {
    const t = open("Fresh braed daily");
    expect(t.el.getAttribute("spellcheck")).toBe("false");
    // A suggestion names the word it replaces; the caret stands somewhere else.
    t.edit.select(17, 17);
    const word = document.createRange();
    const letters = t.el.ownerDocument.createTreeWalker(t.el, NodeFilter.SHOW_TEXT).nextNode()!;
    word.setStart(letters, 6);
    word.setEnd(letters, 11);
    const event = new InputEvent("beforeinput", {
      inputType: "insertReplacementText",
      data: "bread",
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, "getTargetRanges", { value: () => [word] });
    t.el.dispatchEvent(event);
    expect(t.edit.value().text).toBe("Fresh bread daily");
    t.edit.end(true);
    expect(t.el.hasAttribute("spellcheck")).toBe(false);
  });

  it("types into a range and beside it, and leaves the page's own nodes as they were", () => {
    const t = open("ab", { runs: [{ start: 0, end: 1, weight: 700 }] });
    t.edit.select(1, 1);
    t.input("insertText", "X");
    expect(t.edit.value()).toEqual({ text: "aXb", runs: [{ start: 0, end: 2, weight: 700 }] });
    t.edit.end(true);
    expect(t.steps()).toEqual([
      { value: { text: "aXb", runs: [{ start: 0, end: 2, weight: 700 }] }, label: "Edit text" },
    ]);
    expect(t.el.firstChild).toBe(t.child);
    expect(t.el.textContent).toBe("ab");
    expect(t.el.hasAttribute("contenteditable")).toBe(false);
  });

  it("does not make a link longer by typing after it", () => {
    const t = open("go", { runs: [{ start: 0, end: 2, href: "/", underline: true }] });
    t.edit.select(2, 2);
    t.input("insertText", "!");
    expect(t.edit.value().runs).toEqual([{ start: 0, end: 2, href: "/", underline: true }]);
  });

  it("deletes a letter of two units whole", () => {
    const t = open("a😀");
    t.edit.select(3, 3);
    t.input("deleteContentBackward");
    expect(t.edit.value().text).toBe("a");
  });

  it("each action is one step; typing in one go is one step", () => {
    const t = open("one");
    t.edit.select(0, 3);
    t.edit.format({ weight: 700 }, "Bold");
    t.edit.format({ italic: true }, "Italic");
    t.edit.select(3, 3);
    for (const c of ["a", "b"]) t.input("insertText", c);
    t.edit.end(true);
    expect(t.steps().map((s) => s.label)).toEqual(["Bold", "Italic", "Edit text"]);
    expect(t.steps().at(-1)?.value).toEqual({
      text: "oneab",
      runs: [{ start: 0, end: 5, weight: 700, italic: true }],
    });
  });

  it("undo inside the edit; Escape keeps the words", () => {
    const t = open("one");
    t.edit.format({ weight: 700 }, "Bold");
    t.edit.step(-1);
    expect(t.edit.value().runs).toEqual([]);
    t.edit.step(1);
    expect(t.edit.value().runs).toHaveLength(1);
    t.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(t.steps().map((s) => s.label)).toEqual(["Bold"]);
  });

  it("typed markup is not kept, a heading has one line, and limits hold", () => {
    const t = open("", {}, "heading");
    t.input("insertText", "<b>Hi</b> there");
    t.input("insertParagraph");
    t.edit.end(true);
    expect(t.steps()[0]?.value.text).toBe("Hi there");
    const long = open("", {}, "heading");
    long.input("insertText", "x".repeat(900));
    expect(long.edit.value().text).toHaveLength(500);
  });

  it("formatting picked at a caret goes to the next letters", () => {
    const t = open("a");
    t.edit.select(1, 1);
    t.edit.format({ italic: true }, "Italic");
    expect(t.edit.look()).toEqual({ italic: true });
    t.input("insertText", "b");
    expect(t.edit.value().runs).toEqual([{ start: 1, end: 2, italic: true }]);
  });

  it("formats what is selected now, before the browser has reported the selection", () => {
    const t = open("Read today");
    t.edit.select(10, 10);
    const words = t.el.firstChild as Text;
    document.getSelection()?.setBaseAndExtent(words, 5, words, 10);
    t.edit.format({ weight: 700 }, "Bold");
    expect(t.edit.value().runs).toEqual([{ start: 5, end: 10, weight: 700 }]);
  });

  it("clears formatting of the selection only", () => {
    const t = open("abcd", { runs: [{ start: 0, end: 4, weight: 700, color: "#ff0000" }] });
    t.edit.select(1, 2);
    t.edit.clear();
    expect(t.edit.value().runs).toEqual([
      { start: 0, end: 1, weight: 700, color: "#ff0000" },
      { start: 2, end: 4, weight: 700, color: "#ff0000" },
    ]);
  });
});

describe("tools in the second window", () => {
  function other() {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const win = frame.contentWindow!;
    second.setState({ win });
    win.document.body.innerHTML = `<div data-text-tools=""><button id="bold"></button></div><i></i>`;
    const press = (selector: string) =>
      win.document
        .querySelector(selector)!
        .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    /** The keyboard goes from the main window to the second one, or to another program. */
    const leave = (to: "second" | "elsewhere", el: HTMLElement) => {
      vi.spyOn(document, "hasFocus").mockReturnValue(false);
      vi.spyOn(win.document, "hasFocus").mockReturnValue(to === "second");
      el.dispatchEvent(new FocusEvent("blur"));
      vi.runAllTimers();
    };
    return { press, leave };
  }
  afterEach(() => {
    second.setState({ win: null });
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("work on the selected words; anything else there ends the edit", () => {
    vi.useFakeTimers();
    const { press, leave } = other();
    const t = open("one two");
    t.edit.select(0, 3);
    leave("second", t.el);
    press("#bold");
    expect(t.onCommit).not.toHaveBeenCalled();
    t.edit.format({ weight: 700 }, "Bold");
    expect(t.edit.value().runs).toEqual([{ start: 0, end: 3, weight: 700 }]);
    press("i");
    expect(t.steps().map((s) => s.label)).toEqual(["Bold"]);
  });

  it("do not keep the edit open when the keyboard goes to another program", () => {
    vi.useFakeTimers();
    const { leave } = other();
    const t = open("one two");
    leave("elsewhere", t.el);
    expect(t.onCommit).toHaveBeenCalledOnce();
  });
});
