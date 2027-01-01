/** The delivery record against the real backend: materials, finding a file, making it again. */
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { RuneDocument } from "@rune/document";
import { CSRF, json, newOwner, photo } from "./business-helpers.ts";
import { insertSection, PATTERNS } from "./helpers.ts";
import { houseDesign } from "./house-design.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

test.use({ actionTimeout: 20_000 });

const run = `r${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";

async function register(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create an account" }).click();
  await dialog.getByRole("textbox", { name: "Email" }).fill(`rae-${run}@example.com`);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill("Rae Record");
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

test("a delivered file is recorded, found again, made again and followed up", async ({ page }) => {
  // Saved files arrive as downloads, not through the system's save dialog.
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  await register(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(`Record ${run}`);
  await page.getByRole("button", { name: "Create organisation" }).click();
  await expect(page).toHaveURL(/#\/b\/[^/]+\/home$/);
  const org = page.url().replace(/\/home$/, "");
  const orgApi = `/api/orgs/${org.split("/").at(-1)}`;

  const dialog = page.getByRole("dialog");
  await page.goto(`${org}/projects`);
  await page.getByRole("button", { name: "New workspace" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Our own");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "New project" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Poster");
  await dialog.getByRole("button", { name: "Create and open" }).click();
  await insertSection(page, PATTERNS.hero);
  await expect(page.getByText("Synced", { exact: true })).toBeVisible({ timeout: 30_000 });

  // A delivery of the project, sent without approval.
  await page.goto(`${org}/deliveries`);
  await page.getByRole("button", { name: "New delivery" }).click();
  await dialog.getByRole("textbox", { name: "Title" }).fill("Poster files");
  await dialog.getByRole("button", { name: "Create delivery" }).click();
  await page.getByRole("combobox", { name: "Project" }).selectOption({ label: "Poster" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Files (1)" })).toBeVisible({ timeout: 90_000 });
  await page.getByText(/^Made of \d+$/).click();
  await expect(page.getByRole("list", { name: /^Made of:/ })).toContainText("Licence unknown");
  await page.getByRole("button", { name: "Mark ready" }).click();
  await page.getByRole("button", { name: "Send…" }).click();
  await dialog.getByRole("textbox", { name: "Why send it" }).fill("Client is waiting");
  await dialog.getByRole("textbox", { name: "Recipients" }).fill("Sam Rivera <sam@example.com>");
  await dialog.getByRole("button", { name: "Send unapproved work" }).click();

  // The link as a QR code, for a printed proof.
  await dialog.getByRole("button", { name: "QR code" }).click();
  await expect(dialog.getByRole("img", { name: /^QR code for/ })).toBeVisible();
  const [code] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Save SVG" }).click(),
  ]);
  expect(readFileSync(await code.path(), "utf8")).toContain("<svg");
  await dialog.getByRole("button", { name: "Done" }).click();
  const sentUrl = page.url();

  // Which file is this: the delivered file is found, another one is not.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /^Download (?!all)/ }).click(),
  ]);
  const delivered = readFileSync(await download.path());
  await page.goto(`${org}/deliveries`);
  await page.getByRole("button", { name: "Which file?" }).click();
  const sentBodies: number[] = [];
  page.on("request", (r) => sentBodies.push(r.postDataBuffer()?.length ?? 0));
  const choose = dialog.getByLabel("Drop or choose a file");
  await choose.setInputFiles({ name: "renamed.png", mimeType: "image/png", buffer: delivered });
  const result = dialog.getByRole("region", { name: "Result" });
  await expect(result).toContainText("Poster files");
  await expect(result).toContainText("To Sam Rivera");
  await expect(result).toContainText("From Poster");
  // The list on this device answers beside it: not of this file yet, then of the same bytes saved here.
  await expect(result).toContainText("Not known here");
  await page.evaluate(
    async (bytes) => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      const { printsHere, short } = await load("/src/exports/prints.ts");
      const { keepExport } = await load("/src/exports/record.ts");
      const { sha256 } = await printsHere(new Blob([Uint8Array.from(bytes)]), false);
      const hash = short(sha256);
      await keepExport({
        v: 1,
        hash,
        name: "from-here.png",
        size: bytes.length,
        format: "PNG",
        at: new Date().toISOString(),
        project: { id: "d_elsewhere1", name: "Kept here" },
        parts: [],
        mark: hash,
        whole: true,
      });
    },
    [...delivered],
  );
  await choose.setInputFiles({ name: "both.png", mimeType: "image/png", buffer: delivered });
  await expect(result).toContainText("Kept here");
  await expect(result).toContainText("To Sam Rivera");
  await expect(dialog).toContainText("where the last file you saved came from");
  await page.screenshot({ path: "../../.tmp/which-file-both.png" });
  // Without the server the device still answers.
  await page.route("**/deliveries/by-hash/**", (route) => route.abort());
  await choose.setInputFiles({ name: "offline.png", mimeType: "image/png", buffer: delivered });
  await expect(result).toContainText("Kept here");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(result).not.toContainText("To Sam Rivera");
  await page.unroute("**/deliveries/by-hash/**");
  await choose.setInputFiles({
    name: "other.png",
    mimeType: "image/png",
    buffer: Buffer.from("something else"),
  });
  await expect(result).toContainText("Not found in your deliveries");
  expect(Math.max(0, ...sentBodies), "the file is never uploaded").toBeLessThan(delivered.length);
  await dialog.getByRole("button", { name: "Close" }).click();

  // Make again: a new draft from the stored design, nothing sent.
  await page.goto(sentUrl);
  await page.getByRole("button", { name: "Make again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Poster files (again)" })).toBeVisible({
    timeout: 90_000,
  });
  await expect(page.getByRole("heading", { name: "Files (1)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark ready" })).toBeVisible();

  // A comment on a part, then a new round after that part changed.
  const [project] = await json<{ items: { id: string }[] }>(
    page.request.get(`${orgApi}/projects`),
  ).then((r) => r.items);
  if (!project) throw new Error("no project");
  type Node = { props: { text?: string } };
  type Document = { pageOrder: string[]; nodes: Record<string, Node> };
  const read = () =>
    json<{ revision: number; document: Document }>(page.request.get(`/api/projects/${project.id}`));
  const { revision, document } = await read();
  const [changed, kept] = Object.entries(document.nodes).filter(([, n]) => n.props.text);
  if (!changed || !kept) throw new Error("the section has no texts");
  const review = await json<{ id: string }>(
    page.request.post(`${orgApi}/reviews`, {
      headers: CSRF,
      data: { project_id: project.id, title: "Poster proof" },
    }),
  );
  for (const [node_id, body] of [
    [changed[0], "Say it shorter"],
    [kept[0], "This is right"],
  ]) {
    await json(
      page.request.post(`${orgApi}/reviews/${review.id}/comments`, {
        headers: CSRF,
        data: { body, node_id, page_id: document.pageOrder[0] },
      }),
    );
  }
  changed[1].props.text = "Shorter";
  await json(
    page.request.put(`/api/projects/${project.id}/document`, {
      headers: CSRF,
      data: { base_revision: revision, document },
    }),
  );
  const second = await json<{ id: string }>(
    page.request.post(`${orgApi}/reviews/${review.id}/rounds`, { headers: CSRF, data: {} }),
  );
  await page.goto(`${org}/reviews/${second.id}`);
  const earlier = page.getByRole("region", { name: "Earlier comments" });
  const entry = (text: string) => earlier.getByRole("listitem").filter({ hasText: text });
  await expect(entry("Say it shorter").first()).toContainText("Changed");
  await expect(entry("This is right").first()).toContainText("Not changed");
  await expect(earlier).toContainText("Nothing else changed.");
});

test("a client sees what they asked for, what changed, and that nothing else did", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const { org, api } = await newOwner(page, `ada-${run}@example.com`, "Ada Asked", "Studio West");
  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const workspace = await post<{ id: string }>(`${api}/workspaces`, { name: "Juniper Homes" });
  const project = await post<{ id: string }>(`${api}/projects`, {
    name: "Open house",
    workspace_id: workspace.id,
  });
  const change = async (edit: (doc: RuneDocument) => RuneDocument) => {
    const url = `/api/projects/${project.id}`;
    const now = await json<{ revision: number; document: RuneDocument }>(page.request.get(url));
    await json(
      page.request.put(`${url}/document`, {
        headers: CSRF,
        data: { base_revision: now.revision, document: edit(now.document) },
      }),
    );
  };
  const words = (from: string, to: string) =>
    change((doc) => {
      const next = structuredClone(doc);
      const hit = Object.values(next.nodes).filter((n) => {
        const props = n.props as { text?: string };
        if (!props.text?.includes(from)) return false;
        props.text = props.text.replace(from, to);
        return true;
      });
      if (!hit.length) throw new Error(`nothing says ${from}`);
      return next;
    });
  await change((doc) => ({ ...houseDesign(), id: doc.id }));

  type Round = { id: string; links: { token: string }[] };
  const cleo = { name: "Cleo Hart", email: "cleo@example.com" };
  const first = await post<Round>(`${api}/reviews`, {
    project_id: project.id,
    title: "Open house",
    external: [cleo],
  });
  const design = await json<{ document: RuneDocument }>(
    page.request.get(`/api/projects/${project.id}`),
  );
  const { nodes, pageOrder } = design.document;
  const says = (text: string) =>
    Object.values(nodes).find((n) => (n.props as { text?: string }).text?.includes(text))?.id;
  const shared = `/api/share/${first.links[0]?.token}`;
  for (const [node_id, body] of [
    [says("€465,000"), "The price is 455,000"],
    [says("18 Alder Crescent"), "I like this"],
  ])
    await post(`${shared}/comments`, { body, node_id, page_id: pageOrder[0] });
  await post(`${api}/reviews/${first.id}/comments`, {
    body: "They always ask for less",
    internal: true,
    page_id: pageOrder[0],
  });
  await post(`${shared}/decision`, { decision: "changes_requested", note: "See my comments" });

  // The price is changed, and the comment settled: what was done for it is written down.
  await words("€465,000", "€455,000");
  await page.goto(`${org}/reviews/${first.id}`);
  const thread = page.locator(".th-thread").filter({ hasText: "The price is 455,000" });
  await thread.getByRole("button", { name: "Resolve" }).click();
  await expect(thread.getByRole("insertion")).toContainText("€455,000");
  await expect(thread.getByRole("deletion")).toContainText("€465,000");
  await photo(page, "resolved");

  // These rounds were made without Studio, which uploads what a client may see. The team's app
  // makes up for it as soon as it is open; until then a client is told that it is being prepared.
  const prepared = async () => {
    await page.goto(`${org}/reviews`);
    await expect
      .poll(() => json<unknown[]>(page.request.get(`${api}/reviews/waiting`)), { timeout: 60_000 })
      .toEqual([]);
  };
  const link = async (round: Round) => {
    await prepared();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const client = await context.newPage();
    await client.goto(`/#/share?token=${round.links[0]?.token}`);
    return client;
  };
  const second = await post<Round>(`${api}/reviews/${first.id}/rounds`, {});
  const client = await link(second);
  const earlier = client.getByRole("region", { name: "Your earlier comments" });
  const entry = (text: string) => earlier.getByRole("listitem").filter({ hasText: text }).first();
  await expect(entry("The price is 455,000").getByRole("insertion")).toContainText("€455,000");
  await expect(entry("I like this")).toContainText("Not changed");
  await expect(earlier).toContainText("Nothing else changed.");
  await expect(client.locator("body")).not.toContainText("They always ask for less");

  // Both rounds, cut to the part in question.
  await entry("The price is 455,000").getByRole("button", { name: "Before and after" }).click();
  for (const [round, price] of [
    ["Round 1", "€465,000"],
    ["Round 2", "€455,000"],
  ] as const) {
    const picture = earlier.locator("figure").filter({ hasText: round });
    const part = picture.frameLocator("iframe").getByText(price).first();
    await expect(part).toBeVisible();
    const [frame, text] = [
      await picture.locator(".pp-frame").boundingBox(),
      await part.boundingBox(),
    ];
    if (!frame || !text) throw new Error("not drawn");
    const middle = [text.x + text.width / 2, text.y + text.height / 2] as const;
    expect(middle[0]).toBeGreaterThan(frame.x);
    expect(middle[0]).toBeLessThan(frame.x + frame.width);
    expect(middle[1]).toBeGreaterThan(frame.y);
    expect(middle[1]).toBeLessThan(frame.y + frame.height);
  }
  await photo(client, "asked-changed");
  await client.setViewportSize({ width: 390, height: 844 });
  const wide = await client.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, "nothing runs off the side of a phone").toBeLessThanOrEqual(390);
  await photo(client, "asked-changed-phone");

  // Something nobody asked for is never kept quiet about.
  await words("18 Alder Crescent", "18 Elder Crescent");
  await post(`${api}/reviews/${second.id}/comments`, { body: "Ready" });
  const third = await post<Round>(`${api}/reviews/${second.id}/rounds`, {});
  const later = await link(third);
  const all = later.getByRole("region", { name: "Your earlier comments" });
  await expect(all).toContainText("I like this");
  await expect(all.getByRole("insertion").filter({ hasText: "18 Elder Crescent" })).toBeVisible();
  await later.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(later.getByText("Your approval is recorded")).toBeVisible();
});
