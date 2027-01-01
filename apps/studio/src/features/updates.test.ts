// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createUpdates } from "./updates.ts";

const source = (check: () => Promise<string | null>, install = vi.fn(async () => {})) => ({
  current: async () => "1.0.0",
  check: vi.fn(check),
  install,
});

describe("updates", () => {
  beforeEach(() => localStorage.clear());

  it("finds a version and installs it only when asked", async () => {
    const from = source(async () => "1.1.0");
    const updates = createUpdates(() => from);
    await updates.lookAtStart();
    expect(updates.store.getState()).toMatchObject({ step: "found", version: "1.1.0" });
    expect(from.install).not.toHaveBeenCalled();
    await updates.install();
    expect(from.install).toHaveBeenCalledOnce();
  });

  it("looks once per start, and not at all when switched off", async () => {
    const from = source(async () => null);
    const updates = createUpdates(() => from);
    await updates.lookAtStart();
    await updates.lookAtStart();
    expect(from.check).toHaveBeenCalledOnce();
    updates.setAuto(false);
    const next = createUpdates(() => from);
    await next.lookAtStart();
    expect(from.check).toHaveBeenCalledOnce();
    await next.look();
    expect(next.store.getState().step).toBe("current");
  });

  it("stays quiet offline unless the person asked", async () => {
    const updates = createUpdates(() => source(() => Promise.reject(new Error("offline"))));
    await updates.lookAtStart();
    expect(updates.store.getState().step).toBe("idle");
    await updates.look();
    expect(updates.store.getState().step).toBe("failed");
  });

  it("can be tried again after a failed download", async () => {
    const install = vi.fn(async () => {});
    install.mockRejectedValueOnce(new Error("lost"));
    const updates = createUpdates(() => source(async () => "2.0.0", install));
    await updates.look();
    await updates.install();
    expect(updates.store.getState()).toMatchObject({ step: "failed", version: "2.0.0" });
    await updates.install();
    expect(install).toHaveBeenCalledTimes(2);
  });

  it("stays offered when the person wants to finish something first", async () => {
    const install = vi.fn(async () => false as const);
    const updates = createUpdates(() => ({ ...source(async () => "2.0.0"), install }));
    await updates.look();
    await updates.install();
    expect(updates.store.getState()).toMatchObject({ step: "found", version: "2.0.0" });
  });

  it("stays offered where only its page can be opened", async () => {
    const install = vi.fn(async () => {});
    const updates = createUpdates(() => ({
      ...source(async () => "2.0.0", install),
      byHand: true,
    }));
    await updates.look();
    await updates.install();
    expect(updates.store.getState()).toMatchObject({ step: "found", version: "2.0.0" });
    await updates.install();
    expect(install).toHaveBeenCalledTimes(2);
  });

  it("does nothing where the app is not installed", async () => {
    const updates = createUpdates(() => undefined);
    await updates.look();
    expect(updates.store.getState().step).toBe("idle");
  });
});
