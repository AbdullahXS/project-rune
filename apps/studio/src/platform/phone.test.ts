// @vitest-environment node
/** What is different when the app runs on a phone. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ invoke: vi.fn(async (..._: unknown[]): Promise<unknown> => 0) }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.5.0" }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: tauri.invoke,
  Channel: class {},
}));

import { type Call, createDesktopPlatform, takeOpenedFile, tauriCall } from "./desktop.ts";
import { saveInPieces } from "./desktop-media.ts";
import { CHUNK_BYTES } from "./hash.ts";

const phone = (system: string) => ({ system, service: false, updates: false, windows: false });
beforeEach(() => {
  vi.stubGlobal("__RUNE_DEVICE__", phone("android"));
  tauri.invoke.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe("on a phone", () => {
  it("tells of a newer version on Android, and opens its page", async () => {
    const page = "https://github.com/AbdullahXS/project-rune/releases/tag/v9.0.0";
    const list = [
      { tag_name: "v9.0.0", html_url: page, draft: false, assets: [{ name: "Rune.apk" }] },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => list })),
    );
    const call = vi.fn(async (..._: unknown[]) => null);
    const { updates } = createDesktopPlatform(call as unknown as Call);
    expect(updates?.byHand).toBe(true);
    expect(await updates?.check()).toBe("9.0.0");
    await updates?.install(() => {});
    expect(call).toHaveBeenCalledWith("plugin:opener|open_url", { url: page });
  });

  it("offers no updates on an iPhone, and does not wait for a window to close", () => {
    vi.stubGlobal("__RUNE_DEVICE__", phone("ios"));
    const platform = createDesktopPlatform(async () => null);
    expect(platform.updates).toBeUndefined();
    expect(() => platform.beforeClose?.(async () => true)()).not.toThrow();
    expect(tauri.invoke).not.toHaveBeenCalled();
  });

  it("sends bytes as text on Android only", async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    const headers = { headers: { "x-id": "1" } };
    await tauriCall("upload_append", bytes, headers);
    const [, body, options] = tauri.invoke.mock.calls[0]!;
    const { base64 } = body as { base64: string };
    expect(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))).toEqual(bytes);
    expect(options).toBe(headers);

    await tauriCall("media_size", { key: "a" });
    expect(tauri.invoke.mock.calls[1]?.[1]).toEqual({ key: "a" });
    vi.stubGlobal("__RUNE_DEVICE__", phone("ios"));
    await tauriCall("upload_append", bytes, headers);
    expect(tauri.invoke.mock.calls[2]?.[1]).toBe(bytes);
  });

  it("reads a file from another app in pieces", async () => {
    const name = new TextEncoder().encode("Café.rune");
    const size = CHUNK_BYTES + 5;
    const head = new Uint8Array(5 + name.length + 8);
    const view = new DataView(head.buffer);
    head[0] = 2;
    view.setUint32(1, name.length, true);
    head.set(name, 5);
    view.setBigUint64(5 + name.length, BigInt(size), true);
    const asked: unknown[] = [];
    const call: Call = async (command, args) => {
      if (command === "take_opened_files") return head.buffer;
      asked.push(args);
      const { offset } = args as { offset: number };
      const length = Math.min(CHUNK_BYTES, size - offset);
      return new Uint8Array(length).fill(offset ? 9 : 1).buffer;
    };
    const file = (await takeOpenedFile(call)) as File;
    expect(file.name).toBe("Café.rune");
    expect(file.size).toBe(size);
    expect(asked).toEqual([
      { offset: 0, length: CHUNK_BYTES },
      { offset: CHUNK_BYTES, length: CHUNK_BYTES },
    ]);
    const end = await (file as File).slice(CHUNK_BYTES - 1).arrayBuffer();
    expect([...new Uint8Array(end)]).toEqual([1, 9, 9, 9, 9, 9]);
  });

  it("knows a save that was cancelled at the end from one that was done", async () => {
    const saving = (answer: boolean): Call => {
      return async (command) =>
        command === "save_begin" ? 1 : command === "save_commit" ? answer : undefined;
    };
    expect(await saveInPieces(saving(false), new Blob(["hi"]), "61")).toBe(false);
    expect(await saveInPieces(saving(true), new Blob(["hi"]), "61")).toBe(true);
  });
});
