import { createDocument } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWebPlatform } from "../../platform/web.ts";
import { DeletedProjects, emptyOld } from "./DeletedProjects.tsx";

const app = vi.hoisted(() => ({}) as { platform: ReturnType<typeof createWebPlatform> });
vi.mock("../../platform/index.ts", () => ({ getPlatform: () => app.platform }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v, supports: () => false };

const NOW = Date.parse("2026-03-01T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const add = async (name: string, days: number) => {
  const doc = createDocument({ name });
  await app.platform.projects.put(doc);
  await app.platform.projects.setDeleted(doc.id, daysAgo(days));
  return doc.id;
};
const names = async (list: "list" | "deleted") =>
  (await app.platform.projects[list]()).map((p) => p.name).toSorted();
const press = (label: string) =>
  act(async () => {
    const all = [...document.querySelectorAll("button")];
    all.find((b) => (b.getAttribute("aria-label") ?? b.textContent) === label)?.click();
  });

let root: Root;
beforeEach(() => {
  app.platform = createWebPlatform(`bin-${Math.random()}`);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it("lets go of a project 30 days after it was deleted, not before", async () => {
  await add("Old", 31);
  await add("Fresh", 29);
  expect((await emptyOld(NOW)).map((p) => p.name)).toEqual(["Fresh"]);
  expect(await names("deleted")).toEqual(["Fresh"]);
});

it("brings a project back, and deletes one for good only when asked twice", async () => {
  await add("Shop", 1);
  await add("Poster", 2);
  const show = async () =>
    act(async () =>
      root.render(
        <DeletedProjects
          projects={await app.platform.projects.deleted()}
          now={NOW}
          onClose={() => {}}
          onChanged={() => void show()}
        />,
      ),
    );
  await show();
  expect(document.body.textContent).toContain("29 days left");
  await press("Bring back Shop");
  await vi.waitFor(async () => expect(await names("list")).toEqual(["Shop"]));
  await press("Delete for good: Poster");
  expect(await names("deleted")).toEqual(["Poster"]);
  await press("Yes, delete for good: Poster");
  await vi.waitFor(async () => expect(await names("deleted")).toEqual([]));
  expect(await names("list")).toEqual(["Shop"]);
});
