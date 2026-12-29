// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PlatformAdapter } from "../../platform/types.ts";

const device = vi.hoisted(() => ({ platform: {} as Partial<PlatformAdapter> }));
vi.mock("../../platform/index.ts", async (original) => ({
  ...(await original<typeof import("../../platform/index.ts")>()),
  getPlatform: () => device.platform,
}));

import BackupDialog from "./BackupDialog.tsx";

let root: Root;
const open = async (platform: Partial<PlatformAdapter>) => {
  device.platform = platform;
  await act(async () => root.render(<BackupDialog onClose={() => {}} />));
  return document.body.textContent ?? "";
};
const showFolder = () =>
  [...document.querySelectorAll("button")].find((b) => b.textContent === "Show folder");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  globalThis.CSS ??= { escape: (text: string) => text } as typeof CSS;
  const place = document.createElement("div");
  document.body.replaceChildren(place);
  root = createRoot(place);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("leads to the clients and jobs of this computer, which no backup holds", async () => {
  const show = vi.fn(async () => {});
  const said = await open({ workspaceFolder: { kept: async () => true, show } });
  expect(said).toContain("Clients, jobs and deliveries");
  expect(said).toContain("Not in the backup.");
  expect(said).not.toContain("Everything on this device");
  await act(async () => showFolder()?.click());
  expect(show).toHaveBeenCalledOnce();
});

it("says nothing of them to somebody who has none", async () => {
  for (const platform of [{}, { workspaceFolder: { kept: async () => false, show: vi.fn() } }]) {
    const said = await open(platform);
    expect(said).toContain("Everything on this device");
    expect(said).not.toContain("Clients");
    expect(showFolder()).toBeUndefined();
  }
});
