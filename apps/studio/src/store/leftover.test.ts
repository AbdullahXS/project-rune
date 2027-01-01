import { createDocument, sequentialIds } from "@rune/document";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindPageLifecycle, createEditorStore } from "./editor-store.ts";
import { dropLeftover, keepUnsaved, putAside, readLeftover, unkept } from "./leftover.ts";

const open = (save: () => Promise<void>) => {
  const doc = createDocument({ name: "Harbor", ids: sequentialIds() });
  const store = createEditorStore({ doc, save, autosaveMs: 5 });
  const close: { current: () => Promise<boolean> } = { current: async () => true };
  const unbind = bindPageLifecycle(store, (ready) => {
    close.current = ready;
    return () => {};
  });
  const rename = (name: string) =>
    store.getState().dispatch([{ type: "meta.update", params: { name } }], { label: "Rename" });
  const leave = () => {
    const e = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  return { doc, store, unbind, rename, leave, close };
};
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("work not stored when the page closes", () => {
  it("is put aside when the write cannot finish, and read back", () => {
    const t = open(() => new Promise(() => {}));
    expect(t.leave()).toBe(false);
    expect(readLeftover(t.doc.id)).toBeNull();
    expect(t.rename("Changed").ok).toBe(true);
    expect(t.leave()).toBe(false);
    expect(readLeftover(t.doc.id)?.doc.meta.name).toBe("Changed");
    t.unbind();
  });

  it("is let go once the page lived on and stored it", async () => {
    const t = open(async () => {});
    t.rename("Changed");
    t.leave();
    await vi.waitFor(() => expect(t.store.getState().saveState).toBe("saved"));
    expect(readLeftover(t.doc.id)).toBeNull();
    t.unbind();
  });

  it("asks before closing when it does not fit", () => {
    const t = open(() => new Promise(() => {}));
    t.rename("Changed");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(t.leave()).toBe(true);
    t.unbind();
  });

  it("stays while the page lives when the browser refuses it, and then asks before closing", () => {
    const t = open(() => new Promise(() => {}));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    t.unbind();
    expect(t.leave()).toBe(false);
    expect(keepUnsaved(t.doc)).toBe(false);
    expect(readLeftover(t.doc.id)?.doc).toEqual(t.doc);
    expect(unkept.getState()).toEqual([{ id: t.doc.id, name: "Harbor" }]);
    expect(t.leave()).toBe(true);
    dropLeftover(t.doc.id);
    expect(readLeftover(t.doc.id)).toBeNull();
    expect(unkept.getState()).toEqual([]);
    expect(t.leave()).toBe(false);
  });

  it("the app's window waits for the write, and is told when nothing kept the work", async () => {
    const good = open(async () => {});
    good.rename("Changed");
    expect(await good.close.current()).toBe(true);
    good.unbind();
    const bad = open(() => Promise.reject(new Error("disk full")));
    bad.rename("Changed");
    expect(await bad.close.current()).toBe(true);
    expect(readLeftover(bad.doc.id)?.doc.meta.name).toBe("Changed");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(await bad.close.current()).toBe(false);
    bad.unbind();
  });

  it("damaged or foreign copies are ignored", () => {
    const { doc } = open(async () => {});
    localStorage.setItem(`rune.leftover.${doc.id}`, '{"at":"2026-01-01","doc":{"half":1}}');
    expect(readLeftover(doc.id)).toBeNull();
    localStorage.setItem(`rune.leftover.${doc.id}`, "{");
    expect(readLeftover(doc.id)).toBeNull();
    putAside(doc);
    dropLeftover(doc.id);
    expect(readLeftover(doc.id)).toBeNull();
  });
});
