/**
 * A published page is public, so what is cut off a picture must not be on the server. The site is
 * first published as Rune did it up to 0.3.0, with whole pictures, and then again.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";
import { CSRF, createAccount, json } from "./business-helpers.ts";
import { CROPPED, PLACE, SECRET } from "./pdf-designs.ts";
import { halves } from "./pdf-tools.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `c${Date.now().toString(36)}`;
const ROOT = `/@fs/${resolve(fileURLToPath(new URL("../../..", import.meta.url))).replaceAll("\\", "/")}`;
const ADDRESS = `http://sites.localhost:8040/crop-${run}/`;

test("publishing again takes the hidden part of a picture off the web", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create an account" }).click();
  await createAccount(page, `crop-${run}@example.com`, "Pat Publisher");
  const { id } = await json<{ id: string }>(
    page.request.post("/api/projects", { headers: CSRF, data: { name: "Crop", kind: "graphic" } }),
  );

  /** Builds the site, whole pictures or not, publishes it, and gives back what was sent. */
  const publish = async (whole: boolean) => {
    const sent = await page.evaluate(
      async ([root, build, id, name, whole]) => {
        const load = (path: string) => import(/* @vite-ignore */ path);
        const document = await load(`${root}/packages/document/src/index.ts`);
        const { exportSite } = await load(`${root}/packages/compiler/src/index.ts`);
        const { getPlatform } = await load("/src/platform/index.ts");
        const { buildSite } = await load("/src/publish/build.ts");
        const { publishing } = await load("/src/publish/api.ts");
        const { zipSync } = await load(`${root}/apps/studio/node_modules/fflate/esm/browser.js`);
        const blobs = getPlatform().blobs;
        const keep = (bytes: Uint8Array, type: string) => blobs.put(bytes, type);
        const make = new Function("tools", `return (async () => { ${build} })()`);
        const doc = await make({ ...document, keep });
        const site = await buildSite(doc, doc.pageOrder[0]);
        if (whole) {
          const assets = new Map();
          for (const asset of Object.values(doc.assets) as {
            id: string;
            name: string;
            storage: { sha256: string };
          }[]) {
            const { bytes } = await blobs.get(asset.storage.sha256);
            assets.set(asset.id, { bytes, fileName: asset.name });
          }
          const text = new TextEncoder();
          const files: Record<string, Uint8Array> = {};
          for (const [path, content] of exportSite(doc, { assets }).files) {
            files[path] = typeof content === "string" ? text.encode(content) : content;
          }
          site.archive = new Blob([zipSync(files)]);
        }
        const settings = { name, password: "", indexable: false };
        const answer = await publishing.publish(id, { ...settings, ...site });
        const bytes = new Uint8Array(await site.archive.arrayBuffer());
        return { ok: answer.ok, error: JSON.stringify(answer.error), files: Array.from(bytes) };
      },
      [ROOT, CROPPED, id, `crop-${run}`, whole] as const,
    );
    expect(sent.ok, sent.error).toBe(true);
    return Object.keys(unzipSync(Uint8Array.from(sent.files)));
  };
  /** Every file a visitor can fetch, by what was sent and by what the pages name. */
  const fetched = async (sent: string[]) => {
    const visitor = await page.context().browser()!.newContext();
    const paths = new Set(["", ...sent]);
    const files = new Map<string, Buffer>();
    for (const path of paths) {
      const answer = await visitor.request.get(ADDRESS + path);
      if (!answer.ok()) continue;
      const body = await answer.body();
      files.set(path, body);
      if (!/^$|\.(html|css)$/.test(path)) continue;
      for (const [found] of body.toString().matchAll(/assets\/[\w.-]+/g)) paths.add(found);
    }
    await visitor.close();
    return files;
  };
  const picturesOf = (files: Map<string, Buffer>) =>
    [...files].filter(([path]) => /\.(jpe?g|png|webp|avif|gif)$/.test(path));

  // As it was: the hidden half and the notes of the camera are there for anyone.
  const before = picturesOf(await fetched(await publish(true)));
  expect(before.length).toBeGreaterThan(0);
  expect(
    (
      await halves(
        page,
        before.map(([, b]) => b),
      )
    ).some((h) => h.hidden > 1000),
  ).toBe(true);
  expect(before.some(([, b]) => b.includes(SECRET.words))).toBe(true);
  expect(before.some(([, b]) => b.includes(PLACE))).toBe(true);

  const files = await fetched(await publish(false));
  const after = picturesOf(files);
  const seen = await halves(
    page,
    after.map(([, b]) => b),
  );
  expect(seen).toHaveLength(after.length);
  expect(seen.some((h) => h.shown > 1000)).toBe(true);
  expect(seen.some((h) => h.open > 1000 && h.upright)).toBe(true);
  for (const { hidden } of seen) expect(hidden).toBe(0);
  for (const body of files.values()) {
    expect(body.includes(SECRET.words)).toBe(false);
    expect(body.includes(PLACE)).toBe(false);
  }

  // The old addresses are gone, also for a browser that asks whether its copy is still good.
  for (const [path] of before) {
    for (const headers of [{}, { "If-None-Match": "*" }] as Record<string, string>[]) {
      expect((await page.request.get(ADDRESS + path, { headers })).status(), path).toBe(404);
    }
  }
});
