/** Change it once: three files delivered, a phone number changes, two of them go out again. */
import { expect, test } from "@playwright/test";
import type { RuneDocument } from "@rune/document";
import { CSRF, json, newOwner, photo } from "./business-helpers.ts";
import { houseDesign, PHONE } from "./house-design.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");

const run = `o${Date.now().toString(36)}`;
const NEW = "020 555 0199";
/** The line of the flyer and the line of the card that show the number. */
const FLYER = `Juniper Homes · ${PHONE} · €465,000`;

test("a number changes once, and everybody who got it gets the new files", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "showSaveFilePicker"));
  const dialog = page.getByRole("dialog");
  const { org, api: orgApi } = await newOwner(
    page,
    `ona-${run}@example.com`,
    "Ona Once",
    "Studio North",
  );

  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const client = await post<{ id: string }>(`${orgApi}/clients`, { name: "Juniper Homes" });
  const workspace = await post<{ id: string }>(`${orgApi}/workspaces`, {
    name: "Juniper Homes",
    client_id: client.id,
  });
  const project = await post<{ id: string }>(`${orgApi}/projects`, {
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
  const texts = (doc: RuneDocument, edit: (text: string) => string) => {
    const next = structuredClone(doc);
    for (const node of Object.values(next.nodes)) {
      const props = node.props as { text?: string };
      if (props.text) props.text = edit(props.text);
    }
    return next;
  };
  await change((doc) => ({ ...houseDesign(), id: doc.id }));

  // Three files, made by Rune and sent.
  await page.goto(`${org}/deliveries`);
  await page.getByRole("button", { name: "New delivery" }).click();
  await dialog.getByRole("textbox", { name: "Title" }).fill("Print files");
  await dialog.getByRole("button", { name: "Create delivery" }).click();
  await page.getByRole("combobox", { name: "Project" }).selectOption({ label: "Open house" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Files (3)" })).toBeVisible({ timeout: 90_000 });
  await page.getByRole("button", { name: "Mark ready" }).click();
  await page.getByRole("button", { name: "Send…" }).click();
  await dialog.getByRole("textbox", { name: "Why send it" }).fill("The printer is waiting");
  await dialog.getByRole("textbox", { name: "Recipients" }).fill("Sam Field <sam@example.com>");
  await dialog.getByRole("button", { name: "Send unapproved work" }).click();
  const link = await dialog.getByRole("textbox", { name: /^Link for/ }).inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { level: 1, name: "Print files" })).toBeVisible();

  // Moving a heading is no change of what the files say.
  await page.goto(`${org}/deliveries/outdated`);
  await expect(page.getByText("Everything delivered is up to date")).toBeVisible();
  const headline = (marginTop: number) =>
    change((doc) => {
      const next = structuredClone(doc);
      const title = Object.values(next.nodes).find(
        (n) => (n.props as { text?: string }).text === "18 Alder Crescent",
      );
      if (!title) throw new Error("no headline");
      (title.style.base as Record<string, unknown>).marginTop = marginTop;
      return next;
    });
  await headline(6);
  await page.reload();
  await expect(page.getByText("Everything delivered is up to date")).toBeVisible();
  await headline(0);

  await change((doc) => texts(doc, (text) => text.replace(PHONE, NEW)));
  await page.goto(`${org}/home`);
  await expect(page.getByRole("heading", { name: "Out of date (2)" })).toBeVisible();
  await photo(page, "home");
  await page.getByRole("link", { name: "Update…" }).click();
  const table = page.getByRole("table", { name: "Delivered files that are out of date" });
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.getByRole("deletion")).toHaveText([FLYER, PHONE]);
  await expect(table.getByRole("insertion")).toHaveText([FLYER.replace(PHONE, NEW), NEW]);
  await expect(table).toContainText("Sam Field");
  await expect(table).not.toContainText("Card front");
  await photo(page, "out-of-date");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table.getByRole("deletion").first()).toBeVisible();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, "nothing runs off the side of a phone").toBeLessThanOrEqual(390);
  await photo(page, "out-of-date-phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  // Both made again, looked at next to the old ones, and sent in one go.
  await page.getByRole("button", { name: "Update 2 files" }).click();
  const pictures = dialog.getByRole("img");
  await expect(pictures).toHaveCount(4, { timeout: 90_000 });
  for (const picture of await pictures.all())
    expect(
      await picture.evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth)),
    ).toBeGreaterThan(0);
  // Each pair shows where it changed: in both pictures, and only around the number.
  await expect(dialog.locator(".bz-changed").first()).toBeVisible();
  // In pixels of the picture: one line of text and a little air.
  const frames = await dialog.locator(".bz-changed").evaluateAll((all) =>
    all.map((frame) => {
      const picture = frame.parentElement?.querySelector("img") as HTMLImageElement;
      const share = frame.getBoundingClientRect().height / picture.getBoundingClientRect().height;
      return share * picture.naturalHeight;
    }),
  );
  expect(frames).toHaveLength(4);
  for (const height of frames) expect(height).toBeLessThan(40);
  await expect(dialog).toContainText("Goes along unchanged: Card front");
  await photo(page, "new-versions");
  const send = dialog.getByRole("button", { name: "Send 2 to 1 delivery" });
  await expect(send).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Why send it anyway?" }).fill("Only the number is new");
  await send.click();
  await expect(dialog.getByRole("textbox", { name: "Link for sam@example.com" })).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Everything delivered is up to date")).toBeVisible();

  // The client sees it under the link of the first time.
  await visitor.reload();
  await expect(visitor.getByText(/^Replaced on/)).toBeVisible();
  await visitor.getByRole("button", { name: "Open the new version" }).click();
  await expect(visitor.getByText(/^3 files · sent/)).toBeVisible();
  await expect(visitor.getByText(/^Replaced on/)).toHaveCount(0);
  const file = (name: string) => visitor.getByRole("listitem").filter({ hasText: name });
  await expect(file("Flyer")).toContainText(/_v2\.png.*New version, sent/);
  await expect(file("Card back")).toContainText(/_v2\.png.*New version, sent/);
  await expect(file("Card front")).toContainText("_v1.png");
  await expect(file("Card front")).not.toContainText("New version");
  await photo(visitor, "client");
  await visitor.setViewportSize({ width: 390, height: 844 });
  await photo(visitor, "client-phone");

  // Everything ever sent can be searched, by what was in it.
  await page.getByRole("radio", { name: "Files", exact: true }).click();
  await page.getByRole("searchbox", { name: /^Text in the file/ }).fill("020 555 0142");
  const found = page.getByRole("table", { name: "Delivered files" });
  await expect(found.getByRole("row")).toHaveCount(3);
  await expect(found.getByRole("cell", { name: "Replaced" })).toHaveCount(2);
  await photo(page, "search");
  await page.getByRole("searchbox", { name: /^Text in the file/ }).fill("no such words");
  await expect(page.getByText("Not in any delivered file")).toBeVisible();
});
