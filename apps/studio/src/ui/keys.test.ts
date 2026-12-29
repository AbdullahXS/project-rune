import { expect, it } from "vitest";
import { writtenKeys } from "./keys.ts";

it("writes keys as they stand on the keyboard", () => {
  expect(writtenKeys("Ctrl+Shift+G", false)).toBe("Ctrl+Shift+G");
  expect(writtenKeys("Ctrl+Shift+G", true)).toBe("⇧⌘G");
  expect(writtenKeys("Ctrl+Alt+C  V", true)).toBe("⌥⌘C  V");
  expect(writtenKeys("Ctrl+K  Ctrl+/", true)).toBe("⌘K  ⌘/");
  expect(writtenKeys("Ctrl++", true)).toBe("⌘+");
  expect(writtenKeys("Ctrl", true)).toBe("⌘");
  expect(writtenKeys("Ctrl+click", true)).toBe("⌘click");
  expect(writtenKeys("Turned off for this shape", true)).toBe("Turned off for this shape");
});
