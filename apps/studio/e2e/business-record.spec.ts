/** The delivery record against the real backend: materials, finding a file, making it again. */
import { readFileSync } from "node:fs";
import { type APIResponse, expect, type Page, test } from "@playwright/test";
import { insertSection, PATTERNS } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `r${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";
const CSRF = { "X-Rune-CSRF": "1" };

async function json<T>(response: Promise<APIResponse>): Promise<T> {
  const r = await response;
  expect(r.ok(), `${r.url()} ${r.status()}`).toBe(true);
  return (r.status() === 204 ? undefined : await r.json()) as T;
}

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
  await expect(page.getByRole("region", { name: "Changed since" })).toContainText("Say it shorter");
  await expect(page.getByRole("region", { name: "Unchanged" })).toContainText("This is right");
});
