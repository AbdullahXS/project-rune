/** Live updates, who is on a project, and old delivery links, against the real backend. */
import { type APIResponse, expect, type Page, test } from "@playwright/test";
import { canvas, insertSection, PATTERNS } from "./helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `l${Date.now().toString(36)}`;
const PASSWORD = "correct horse battery";
const CSRF = { "X-Rune-CSRF": "1" };

async function register(page: Page, email: string, name: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Email" }).fill(email);
  await dialog.getByRole("textbox", { name: /Display name/ }).fill(name);
  await dialog.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await dialog.getByRole("button", { name: "Create account" }).click();
  await expect(dialog).toBeHidden();
}

async function json<T>(response: Promise<APIResponse>): Promise<T> {
  const r = await response;
  expect(r.ok(), `${r.url()} ${r.status()}`).toBe(true);
  return (r.status() === 204 ? undefined : await r.json()) as T;
}

test("people see each other, comments arrive at once, and old links lead on", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create an account" }).click();
  await register(page, `olive-${run}@example.com`, "Olive Owner");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Organisations" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill(`Live ${run}`);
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

  // A second person in the same organisation.
  await page.goto(`${org}/team`);
  await page.getByRole("button", { name: "Invite people" }).first().click();
  await dialog.getByRole("textbox", { name: "Email address" }).fill(`mia-${run}@example.com`);
  await dialog.getByRole("combobox", { name: "Role" }).selectOption("creator");
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const invitation = await page.getByRole("textbox", { name: "Invitation link" }).inputValue();
  await page.getByRole("button", { name: "Done" }).click();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mia = await context.newPage();
  await mia.goto(invitation);
  await mia.getByRole("button", { name: "Create an account" }).click();
  await register(mia, `mia-${run}@example.com`, "Mia Member");
  await mia.getByRole("button", { name: "Accept invitation" }).click();
  await expect(mia).toHaveURL(/#\/b\/[^/]+\/home$/);

  await page.goto(`${org}/projects`);
  await page.getByRole("button", { name: "New project" }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Poster");
  await dialog.getByRole("button", { name: "Create and open" }).click();
  await insertSection(page, PATTERNS.hero);
  await expect(page.getByText("Synced", { exact: true })).toBeVisible({ timeout: 30_000 });

  await mia.goto(`${org}/projects`);
  await mia.getByRole("button", { name: "Open Poster" }).click();
  await expect(canvas(mia).locator("section").first()).toBeVisible({ timeout: 30_000 });
  await expect(mia.getByText("Olive Owner is on this page")).toBeVisible({ timeout: 5000 });
  await expect(page.getByText("Mia Member is on this page")).toBeVisible({ timeout: 2000 });
  await mia.close();
  await expect(page.getByText("Mia Member is on this page")).toBeHidden({ timeout: 30_000 });

  // A comment from a link, without an account, is on screen within two seconds.
  const [project] = await json<{ items: { id: string; workspace_id: string }[] }>(
    page.request.get(`${orgApi}/projects`),
  ).then((r) => r.items);
  if (!project) throw new Error("no project");
  const review = await json<{ id: string }>(
    page.request.post(`${orgApi}/reviews`, {
      headers: CSRF,
      data: { project_id: project.id, title: "Poster proof" },
    }),
  );
  const shared = await json<{ token: string }>(
    page.request.post(`${orgApi}/reviews/${review.id}/links`, {
      headers: CSRF,
      data: { permissions: ["view", "comment"] },
    }),
  );
  await page.goto(`${org}/reviews/${review.id}`);
  await expect(page.getByRole("heading", { name: "Poster proof" })).toBeVisible();
  await page.waitForTimeout(1500);
  await json(
    page.request.post(`/api/share/${shared.token}/comments`, {
      data: { body: "Make the price bigger", name: "Cleo" },
    }),
  );
  await expect(page.getByText("Make the price bigger")).toBeVisible({ timeout: 2000 });

  // A delivery, then a newer version of it.
  const read = () =>
    json<{ revision: number; document: Document }>(page.request.get(`/api/projects/${project.id}`));
  type Document = {
    pageOrder: string[];
    nodes: Record<string, { props: { text?: string } }>;
  };
  const prepare = async (title: string, replaces?: string) => {
    const delivery = await json<{ id: string }>(
      page.request.post(`${orgApi}/deliveries`, {
        headers: CSRF,
        data: { title, workspace_id: project.workspace_id, replaces_id: replaces ?? null },
      }),
    );
    await json(
      page.request.post(`${orgApi}/deliveries/${delivery.id}/items`, {
        headers: CSRF,
        multipart: {
          file: {
            name: "hero.svg",
            mimeType: "image/svg+xml",
            buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'),
          },
          project_id: project.id,
          page_id: (await read()).document.pageOrder[0] as string,
        },
      }),
    );
    await json(page.request.post(`${orgApi}/deliveries/${delivery.id}/ready`, { headers: CSRF }));
    return delivery.id;
  };
  const send = async (title: string, replaces?: string) => {
    const id = await prepare(title, replaces);
    const sent = await json<{ links: { token: string }[] }>(
      page.request.post(`${orgApi}/deliveries/${id}/send`, {
        headers: CSRF,
        data: { recipients: [{ email: "cleo@client.example.com" }], override_reason: "test" },
      }),
    );
    return { id, token: sent.links[0]?.token as string };
  };
  const first = await send("Poster files");

  await page.goto(`${org}/deliveries/${first.id}`);
  await expect(page.getByRole("button", { name: "New version" })).toBeVisible();
  await page.waitForTimeout(1500);
  const current = await read();
  const words = Object.values(current.document.nodes).find((n) => n.props.text);
  if (!words) throw new Error("no text in the design");
  words.props.text = "Now 11.90";
  await json(
    page.request.put(`/api/projects/${project.id}/document`, {
      headers: CSRF,
      data: { base_revision: current.revision, document: current.document },
    }),
  );
  await expect(page.getByText("Out of date")).toBeVisible({ timeout: 5000 });
  await page.screenshot({ path: "../../.tmp/live-out-of-date.png" });
  await page.getByRole("button", { name: /^Intended:/ }).click();
  await expect(page.getByText("Kept as sent")).toBeVisible();

  const second = await send("Poster files v2", first.id);
  await expect(page.getByText("Replaced on")).toBeVisible({ timeout: 5000 });

  const client = await browser.newPage();
  await client.goto(`/#/share?token=${first.token}`);
  await expect(client.getByText("Replaced on")).toBeVisible();
  await client.screenshot({ path: "../../.tmp/live-replaced-link.png" });
  await client.getByRole("button", { name: "Open the new version" }).click();
  await expect(client.getByRole("heading", { name: "Poster files v2" })).toBeVisible();
  await expect(client.getByText("Replaced on")).toBeHidden();

  // A third version for someone else, kept from the links of the second.
  await page.goto(`${org}/deliveries/${await prepare("Poster files v3", second.id)}`);
  await page.getByRole("button", { name: "Send…" }).click();
  const sending = page.getByRole("dialog");
  await sending.getByLabel("Why send it without approval?").fill("test");
  const oldLinks = sending.getByRole("checkbox", { name: "Old links open this version" });
  await expect(oldLinks).toBeChecked();
  await oldLinks.press("Space");
  await expect(oldLinks).not.toBeChecked();
  await page.screenshot({ path: "../../.tmp/live-old-links.png" });
  await sending.getByRole("button", { name: "Send unapproved work" }).click();
  await expect(page.getByRole("button", { name: "New version" })).toBeAttached();
  // Only the part after # differs, so the page is left first.
  await client.goto("about:blank");
  await client.goto(`/#/share?token=${second.token}`);
  await expect(client.getByRole("heading", { name: "Poster files v2" })).toBeVisible();
  await expect(client.getByText("Replaced on")).toBeHidden();
  await client.goto("about:blank");
  await client.goto(`/#/share?token=${first.token}`);
  await expect(client.getByText("Replaced on")).toBeVisible();

  const [link] = await json<{ id: string }[]>(
    page.request.get(`${orgApi}/deliveries/${first.id}/links`),
  );
  await json(page.request.delete(`${orgApi}/share-links/${link?.id}`, { headers: CSRF }));
  await client.reload();
  await expect(client.getByRole("heading", { name: "This link isn't available" })).toBeVisible();
  await expect(client.getByText("Poster files v2")).toBeHidden();
  expect(second.token).not.toBe(first.token);
  await client.close();
  await context.close();
});
