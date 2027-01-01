// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PlatformAdapter, Steps } from "../../platform/types.ts";

const device = vi.hoisted(() => ({ platform: {} as Partial<PlatformAdapter> }));
vi.mock("../../platform/index.ts", async (original) => ({
  ...(await original<typeof import("../../platform/index.ts")>()),
  getPlatform: () => device.platform,
}));

const local = vi.hoisted(() => ({ chooseLocal: vi.fn(), base: null as string | null }));
vi.mock("../../api/local.ts", async (original) => ({
  ...(await original<typeof import("../../api/local.ts")>()),
  chooseLocal: local.chooseLocal,
  localChosen: () => false,
}));
vi.mock("../../api/server.ts", async (original) => ({
  ...(await original<typeof import("../../api/server.ts")>()),
  apiBase: () => local.base,
}));

import BackupDialog from "./BackupDialog.tsx";

let root: Root;
const open = async (platform: Partial<PlatformAdapter>) => {
  device.platform = platform;
  await act(async () => root.render(<BackupDialog onClose={() => {}} />));
  return document.body.textContent ?? "";
};
beforeEach(() => {
  local.base = null;
  local.chooseLocal.mockClear();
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

const folder = (kept: boolean) => ({
  kept: async () => kept,
  show: vi.fn(async () => {}),
  backup: vi.fn(async (_name: string, _steps: Steps): Promise<number | null> => 0),
  restore: vi.fn(async (_steps: Steps) => true),
});
const press = (name: string) =>
  act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>("#backup-workspace-part button")]
      .find((b) => b.textContent === name)
      ?.click(),
  );
const said = () => document.body.textContent ?? "";

it("puts the clients and jobs of this computer in a file of their own", async () => {
  const workspaceFolder = folder(true);
  await open({ workspaceFolder });
  expect(said()).toContain("Clients, jobs and deliveries");
  expect(said()).not.toContain("Everything on this device");
  await press("Back up…");
  expect(workspaceFolder.backup.mock.calls[0]?.[0]).toMatch(
    /^Rune workspace \d{4}-\d\d-\d\d\.runeworkspace$/,
  );
  expect(said()).toContain("The workspace is saved.");

  workspaceFolder.backup.mockResolvedValueOnce(2);
  await press("Back up…");
  expect(said()).toContain("2 files were missing");
  // The person closed the dialog: nothing to say.
  workspaceFolder.backup.mockResolvedValueOnce(null);
  await press("Back up…");
  expect(said()).not.toContain("saved");
  workspaceFolder.backup.mockRejectedValueOnce(new Error("There is not enough free space."));
  await press("Back up…");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("not enough free space");
});

it("asks before another workspace takes the place of this one", async () => {
  const workspaceFolder = folder(true);
  await open({ workspaceFolder });
  await press("Restore…");
  expect(workspaceFolder.restore).not.toHaveBeenCalled();
  expect(said()).toContain("put aside");
  await press("Cancel");
  await press("Show folder");
  expect(workspaceFolder.show).toHaveBeenCalledOnce();
  await press("Restore…");
  await press("Choose file…");
  expect(workspaceFolder.restore).toHaveBeenCalledOnce();
  expect(local.chooseLocal).toHaveBeenCalledOnce();
});

it("does not leave the server somebody is signed in to", async () => {
  local.base = "https://studio.example.com";
  await open({ workspaceFolder: folder(false) });
  await press("Restore…");
  expect(local.chooseLocal).not.toHaveBeenCalled();
  expect(said()).toContain("Use on this computer");
});

it("opens nothing when the restore was cancelled or failed", async () => {
  const workspaceFolder = folder(false);
  await open({ workspaceFolder });
  workspaceFolder.restore.mockResolvedValueOnce(false);
  await press("Restore…");
  workspaceFolder.restore.mockRejectedValueOnce(new Error("This is not a backup of a workspace"));
  await press("Restore…");
  expect(local.chooseLocal).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("not a backup");
});

it("offers only to restore where there is none yet, and nothing outside the Windows app", async () => {
  await open({ workspaceFolder: folder(false) });
  expect(said()).toContain("Everything on this device");
  await press("Back up…");
  expect(device.platform.workspaceFolder?.backup).not.toHaveBeenCalled();
  await act(async () => root.unmount());
  root = createRoot(document.body.appendChild(document.createElement("div")));
  expect(await open({})).not.toContain("Clients");
});
