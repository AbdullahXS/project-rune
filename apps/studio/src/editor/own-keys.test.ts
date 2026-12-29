import { beforeEach, describe, expect, it } from "vitest";
import {
  chooseKeys,
  comboOf,
  commandWith,
  EDIT_KEYS,
  keysNow,
  keysOf,
  ownKeys,
  readKeys,
  refusedKeys,
  TOOL_KEYS,
} from "./own-keys.ts";
import { resolveShortcut } from "./shortcuts.ts";

const press = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent("keydown", { key, ...init });

beforeEach(() => ownKeys.setState({ keys: {} }));

describe("own shortcuts", () => {
  it("lists every command with the keys that really start it", () => {
    for (const { id, usual } of [...TOOL_KEYS, ...EDIT_KEYS]) {
      const parts = usual.split("+");
      const e = press(parts.at(-1)!.toLowerCase(), {
        ctrlKey: parts.includes("Ctrl"),
        shiftKey: parts.includes("Shift"),
        altKey: parts.includes("Alt"),
      });
      expect(resolveShortcut(e), usual).toBe(id);
      expect(comboOf(e)).toBe(usual);
      expect(refusedKeys(usual), usual).toBeNull();
    }
  });

  it("starts a command with its new keys only", () => {
    chooseKeys("tool-rectangle", "Q");
    expect(resolveShortcut(press("q"))).toBe("tool-rectangle");
    expect(resolveShortcut(press("r"))).toBeNull();
    expect(resolveShortcut(press("t"))).toBe("tool-text");
    expect(keysNow("R")).toBe("Q");
    chooseKeys("tool-rectangle", "R");
    expect(ownKeys.getState().keys).toEqual({});
  });

  it("takes keys from the command that had them, and says which that is", () => {
    expect(commandWith("Ctrl+G", "duplicate")?.id).toBe("group");
    chooseKeys("duplicate", "Ctrl+G");
    expect(resolveShortcut(press("g", { ctrlKey: true }))).toBe("duplicate");
    expect(resolveShortcut(press("g", { metaKey: true }))).toBe("duplicate");
    expect(resolveShortcut(press("d", { ctrlKey: true }))).toBeNull();
    expect(keysOf("group")).toBe("");
  });

  it("refuses keys that mean something everywhere, and those of the browser", () => {
    expect(refusedKeys("Ctrl+Z")).toContain("Undo");
    expect(refusedKeys("Ctrl+W")).toContain("browser");
    expect(refusedKeys("Ctrl+Shift+G")).toBeNull();
  });

  it("reads keys by what is written on them", () => {
    expect(comboOf(press("!", { shiftKey: true, code: "Digit1" }))).toBe("Shift+1");
    expect(comboOf(press("ç", { altKey: true, metaKey: true, code: "KeyC" }))).toBe("Ctrl+Alt+C");
    expect(comboOf(press("Shift", { shiftKey: true }))).toBeNull();
  });

  it("leaves out stored keys that cannot be", () => {
    expect(readKeys("no JSON")).toEqual({});
    expect(readKeys("[1]")).toEqual({});
    expect(
      readKeys(
        JSON.stringify({ group: "Q", ungroup: "Q", duplicate: "Ctrl+Z", nothing: "X", flipX: "" }),
      ),
    ).toEqual({ group: "Q", flipX: "" });
  });
});
