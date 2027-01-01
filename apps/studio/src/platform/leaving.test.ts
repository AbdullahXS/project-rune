/** Closing Rune, or replacing it by a newer version, must not cost work. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const window_ = vi.hoisted(() => ({ close: null as ((e: object) => Promise<void>) | null }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: vi.fn(),
  Channel: class {},
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async (then: (e: object) => Promise<void>) => {
      window_.close = then;
      return () => {};
    },
  }),
}));
const catchUp = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../features/desktop/project-file.ts", () => ({ projectFiles: { catchUp } }));

import { createDesktopPlatform } from "./desktop.ts";

const done: string[] = [];
const create = () =>
  createDesktopPlatform(async (command) => {
    done.push(command);
  });
const objects = (e: Event) => e.preventDefault();
// In the app Tauri puts a dialog of its own in this place, which answers later.
const later = (yes: boolean) => Promise.resolve(yes) as unknown as boolean;
const answer = (yes: boolean) => vi.spyOn(window, "confirm").mockReturnValue(later(yes));

beforeEach(() => {
  done.length = 0;
  catchUp.mockClear();
});
afterEach(() => {
  window.removeEventListener("beforeunload", objects);
  vi.restoreAllMocks();
});

it("saves the open project and the project files before an update is installed", async () => {
  const p = create();
  p.beforeClose?.(async () => {
    done.push("saved");
    return true;
  });
  const ask = answer(false);
  expect(await p.updates?.install(() => {})).not.toBe(false);
  expect(done).toEqual(["update_fetch", "saved", "update_install"]);
  expect(catchUp).toHaveBeenCalledOnce();
  expect(ask).not.toHaveBeenCalled();
});

it("asks before an update when a film is being exported, and waits when told to", async () => {
  const p = create();
  window.addEventListener("beforeunload", objects);
  const ask = answer(false);
  expect(await p.updates?.install(() => {})).toBe(false);
  expect(done).toEqual(["update_fetch"]);
  ask.mockReturnValue(later(true));
  await p.updates?.install(() => {});
  expect(done.at(-1)).toBe("update_install");
});

it("asks before the window closes on a film export or on work that cannot be saved", async () => {
  const p = create();
  let kept = true;
  p.beforeClose?.(async () => kept);
  const close = async () => {
    const event = { preventDefault: vi.fn() };
    await window_.close?.(event);
    return event.preventDefault.mock.calls.length === 0;
  };
  const ask = answer(false);
  expect(await close()).toBe(true);
  expect(ask).not.toHaveBeenCalled();
  window.addEventListener("beforeunload", objects);
  expect(await close()).toBe(false);
  window.removeEventListener("beforeunload", objects);
  kept = false;
  expect(await close()).toBe(false);
  ask.mockReturnValue(later(true));
  expect(await close()).toBe(true);
});
