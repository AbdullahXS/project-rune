import { createDocument } from "@rune/document";
import { expect, it, vi } from "vitest";
import { createWebPlatform } from "../platform/web.ts";
import { putAside } from "../store/leftover.ts";
import { start } from "./start.tsx";

const app = vi.hoisted(() => ({}) as { platform: ReturnType<typeof createWebPlatform> });
vi.mock("../platform/index.ts", () => ({ getPlatform: () => app.platform }));
vi.mock("./App.tsx", () => ({ App: () => null }));
vi.mock("../entries/index.ts", () => ({ beginEntries: () => {} }));
vi.mock("../offline/register.ts", () => ({ registerServiceWorker: () => {} }));

it("the clean-up at the start keeps the files of changes that were put aside", async () => {
  app.platform = createWebPlatform(`start-${Math.random()}`);
  const { blobs } = app.platform;
  const put = async (text: string) =>
    (await blobs.put(new TextEncoder().encode(text), "image/png")).sha256;
  const [aside, copied, unused] = [await put("aside"), await put("copied"), await put("unused")];
  // The disk was full: the design with its new picture could not be stored, only put aside.
  const doc = createDocument({ name: "Harbor" });
  expect(putAside({ ...doc, meta: { ...doc.meta, seo: { ogImage: aside } } })).toBe(true);
  localStorage.setItem("rune.clipboard", JSON.stringify({ sha256: copied }));
  start(document.body.appendChild(document.createElement("div")));
  await vi.waitFor(async () => expect(await blobs.has(unused)).toBe(false));
  expect([await blobs.has(aside), await blobs.has(copied)]).toEqual([true, true]);
});
