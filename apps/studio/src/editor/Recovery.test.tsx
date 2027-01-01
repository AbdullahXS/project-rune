import { createDocument } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWebPlatform } from "../platform/web.ts";
import { Recovery } from "./Recovery.tsx";

const app = vi.hoisted(() => ({}) as { platform: ReturnType<typeof createWebPlatform> });
vi.mock("../platform/index.ts", () => ({ getPlatform: () => app.platform }));

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  app.platform = createWebPlatform(`recovery-${Math.random()}`);
  const place = document.createElement("div");
  document.body.replaceChildren(place);
  root = createRoot(place);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const failure = { reason: "invalid", message: "The project file is damaged." };
const buttons = () => [...document.querySelectorAll("button")];
const names = async () => (await app.platform.projects.list()).map((p) => p.name);

it("offers the earlier versions of a project that cannot be read", async () => {
  const doc = createDocument({ name: "Shop" });
  const kept: [at: string, label: string, stored: unknown][] = [
    ["2026-03-01T10:00:00Z", "", { ...doc, pages: 7 }],
    [
      "2026-02-01T10:00:00Z",
      "Shown to the client",
      { ...doc, meta: { ...doc.meta, name: "Shop in spring" } },
    ],
    ["2026-01-01T10:00:00Z", "", doc],
  ];
  // Packing them needs more of a browser than there is here.
  Object.assign(app.platform.versions, {
    list: async () => kept.map(([at, label]) => ({ id: at, at, label })),
    get: async (_: string, id: string) => kept.find(([at]) => at === id)?.[2],
  });
  await act(async () =>
    root.render(<Recovery id={doc.id} raw={{}} failure={failure} backup={undefined} />),
  );
  const offered = () => buttons().filter((b) => /2026/.test(b.textContent ?? ""));
  await vi.waitFor(() => expect(offered()).toHaveLength(3));

  // The newest is damaged as well: that is said, and the others are still there.
  await act(async () => offered()[0]?.click());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("This version cannot be read either."),
  );
  expect(await names()).toEqual([]);
  const named = offered().find((b) => b.textContent?.includes("Shown to the client"));
  await act(async () => named?.click());
  await vi.waitFor(async () => expect(await names()).toEqual(["Shop in spring (restored)"]));
});

it("shows no list where there are none", async () => {
  await act(async () =>
    root.render(<Recovery id="d_1" raw={{}} failure={failure} backup={undefined} />),
  );
  expect(document.body.textContent).not.toContain("Earlier versions");
});
