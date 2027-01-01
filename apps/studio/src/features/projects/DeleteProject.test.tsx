import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectRow } from "../../sync/status.ts";
import { DeleteProject } from "./DeleteProject.tsx";

const { removeLocal, deleteCloudCopy, setDeleted, updateCloud } = vi.hoisted(() => ({
  removeLocal: vi.fn(async (_id: string) => {}),
  setDeleted: vi.fn(async (_id: string, _at: string | null) => {}),
  updateCloud: vi.fn(async (_id: string, _update: () => null) => undefined),
  deleteCloudCopy: vi.fn(),
}));
vi.mock("../../platform/index.ts", () => ({
  getPlatform: () => ({ projects: { remove: removeLocal, setDeleted, updateCloud } }),
}));
vi.mock("../../sync/instance.ts", () => ({ getSyncEngine: () => ({ deleteCloudCopy }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no CSS.escape, which react-aria modals call.
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

let root: Root;
const row = (more: Partial<ProjectRow>) =>
  ({
    key: "k",
    name: "Bakery",
    kind: "website",
    updatedAt: "",
    badge: "cloud",
    ...more,
  }) as ProjectRow;
const local = { id: "d_1", cloud: { remoteId: "r1" } } as ProjectRow["local"];
const remote = { id: "r1" } as ProjectRow["remote"];
const open = (props: Partial<ProjectRow>) => {
  const onClose = vi.fn();
  act(() => root.render(<DeleteProject row={row(props)} onClose={onClose} onDeleted={() => {}} />));
  return onClose;
};
const said = (selector: string) => document.querySelector(selector)?.textContent;
const press = () =>
  act(async () =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === "Delete")?.click(),
  );

beforeEach(() => {
  vi.clearAllMocks();
  deleteCloudCopy.mockResolvedValue({ ok: true, data: undefined });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it("deletes a project that is only in the cloud", async () => {
  const closed = open({ remote });
  expect(said("[role=dialog]")).toContain(
    "from the cloud. You can bring it back from Recently deleted.",
  );
  await press();
  expect(closed).toHaveBeenCalled();
  expect(deleteCloudCopy).toHaveBeenCalledWith("r1");
  expect(removeLocal).not.toHaveBeenCalled();
});

it("keeps a project without a cloud copy for 30 days", async () => {
  open({ local: { id: "d_1" } as ProjectRow["local"], badge: "local" });
  expect(said("[role=dialog]")).toContain(
    "from this device. You can bring it back from Recently deleted for 30 days.",
  );
  await press();
  expect(setDeleted).toHaveBeenCalledWith("d_1", expect.stringMatching(/^20/));
  expect(removeLocal).not.toHaveBeenCalled();
  expect(deleteCloudCopy).not.toHaveBeenCalled();
});

it("keeps changes that the cloud does not have", async () => {
  const cloud = { remoteId: "r1", dirtySinceSync: true };
  open({ remote, local: { id: "d_1", cloud } as ProjectRow["local"], badge: "dirty" });
  await press();
  // No longer joined to the cloud's copy, which goes its own way from here.
  expect(updateCloud.mock.calls[0]?.[1]()).toBeNull();
  expect(setDeleted).toHaveBeenCalledWith("d_1", expect.stringMatching(/^20/));
  expect(removeLocal).not.toHaveBeenCalled();
});

it("leaves the cloud copy alone unless asked", async () => {
  const closed = open({ remote, local, badge: "synced" });
  expect(said("[role=dialog]")).toContain("The cloud copy stays.");
  await press();
  expect(closed).toHaveBeenCalled();
  expect(removeLocal).toHaveBeenCalledWith("d_1");
  expect(deleteCloudCopy).not.toHaveBeenCalled();
});

it("keeps everything when the cloud says no", async () => {
  deleteCloudCopy.mockResolvedValue({ ok: false, message: "You cannot delete this." });
  const closed = open({ remote, local, badge: "synced" });
  act(() => document.querySelector<HTMLElement>("input[type=checkbox]")?.click());
  await press();
  expect(said("[role=alert]")).toBe("You cannot delete this.");
  expect(removeLocal).not.toHaveBeenCalled();
  expect(closed).not.toHaveBeenCalled();
});
