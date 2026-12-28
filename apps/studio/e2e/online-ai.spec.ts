import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test as base, expect, type Page } from "@playwright/test";
import { canvas, createProject, insertSection, PATTERNS, undo, waitSaved } from "./helpers.ts";
import { look } from "./look.ts";

/**
 * A service on this computer that speaks chat completions and answers with what a test wrote.
 * No real AI service is ever asked, and the key is not one.
 */
interface Service {
  address: string;
  // biome-ignore lint/suspicious/noExplicitAny: whatever the studio sent
  asked: { path: string; key: string | undefined; body: any }[];
  /** The next answers; `hold` keeps the line open after the first piece. */
  answers: { value: unknown; hold?: boolean; status?: number }[];
  closed: number;
}
const KEY = "test-key-not-real";

function reply(service: Service, response: ServerResponse) {
  const next = service.answers.shift() ?? { value: {}, status: 500 };
  if (next.status) {
    response.writeHead(next.status, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: { message: `No, ${KEY}` } }));
    return;
  }
  response.writeHead(200, { "content-type": "text/event-stream" });
  const line = (data: unknown) => response.write(`data: ${JSON.stringify(data)}\n\n`);
  const text = JSON.stringify(next.value);
  for (const part of text.match(/[\s\S]{1,40}/g) ?? []) {
    line({ choices: [{ delta: { content: part }, finish_reason: null }] });
    if (next.hold) return;
  }
  line({ choices: [{ delta: {}, finish_reason: "stop" }] });
  line({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 100 } });
  response.end("data: [DONE]\n\n");
}

const test = base.extend<{ service: Service; elsewhere: string[] }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright wants the pattern
  service: async ({}, use) => {
    const service: Service = { address: "", asked: [], answers: [], closed: 0 };
    const server: Server = createServer((request, response) => {
      response.setHeader("access-control-allow-origin", "*");
      response.setHeader("access-control-allow-headers", "authorization, content-type");
      if (request.method === "OPTIONS") {
        response.writeHead(204).end();
        return;
      }
      let sent = "";
      request.on("data", (part) => {
        sent += part;
      });
      response.on("close", () => {
        if (!response.writableFinished) service.closed++;
      });
      request.on("end", () => {
        service.asked.push({
          path: request.url ?? "",
          key: request.headers.authorization,
          body: sent ? JSON.parse(sent) : undefined,
        });
        if (request.url === "/v1/models") {
          response.setHeader("content-type", "application/json");
          response.end(JSON.stringify({ data: [{ id: "small-model" }, { id: "large-model" }] }));
        } else reply(service, response);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    service.address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    await use(service);
    server.closeAllConnections();
    server.close();
  },
  /** Everything asked of another address than the studio, its fonts and the service above. */
  elsewhere: [
    async ({ page, baseURL, service }, use) => {
      const urls: string[] = [];
      page.on("request", (r) => {
        const url = new URL(r.url());
        const known = [new URL(baseURL ?? "").host, new URL(service.address).host];
        const fonts = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
        if (/^https?:$/.test(url.protocol) && !known.includes(url.host) && !fonts) {
          urls.push(r.url());
        }
      });
      await use(urls);
      expect(urls).toEqual([]);
    },
    { auto: true },
  ],
});

async function openSetup(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByRole("button", { name: /Set up|On/ }).click();
  return page.getByRole("dialog", { name: "Online AI" });
}

async function connect(page: Page, service: Service) {
  const dialog = page.getByRole("dialog", { name: "Online AI" });
  await dialog.getByLabel("Service").selectOption({ label: "Another compatible address" });
  await dialog.getByRole("textbox", { name: "Address" }).fill(service.address);
  await dialog.getByLabel(/^Key/).fill(KEY);
  await dialog.getByRole("button", { name: "Connect" }).click();
  await expect(dialog.getByLabel("Model")).toBeVisible();
}

async function switchOn(page: Page, service: Service) {
  const dialog = await openSetup(page);
  await connect(page, service);
  await dialog.getByLabel("Model").selectOption("small-model");
  await dialog.getByText("Use online AI").click();
  await expect(dialog.getByRole("switch", { name: "Use online AI" })).toBeChecked();
  return dialog;
}

/** A project made without reloading, because the browser forgets the key then. */
async function project(page: Page, name: string) {
  // The setup lies over the settings it was opened from.
  for (const name of ["Online AI", "Settings"]) {
    const dialog = page.getByRole("dialog", { name, exact: true });
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
}

const section = (pattern: string, more: object = {}) => ({
  pattern,
  eyebrow: "",
  title: "",
  body: "",
  primary: "",
  secondary: "",
  links: [],
  items: [],
  ...more,
});
const PAGE = {
  name: "Bakery",
  brand: "Crumb",
  sections: [
    section("nav-header", { links: ["Bread", "About"], primary: "Order" }),
    section("hero-centered", {
      title: "Bread at your door by seven",
      body: "Baked overnight in Leeds and carried round by bicycle.",
      primary: "Order bread",
      secondary: "See the breads",
    }),
    section("faq-list", {
      title: "Before you order",
      items: [
        ["When do you deliver?", "Before seven, Monday to Saturday."],
        ["Can I pause?", "Yes, until noon the day before."],
      ],
    }),
    section("footer-simple", { links: ["Bread", "About"] }),
  ],
};
const panel = (page: Page) => page.getByRole("complementary", { name: "Online AI" });

test("off: no panel, no request and none of its code", async ({ page, service }) => {
  const files: string[] = [];
  page.on("request", (r) => files.push(new URL(r.url()).pathname));
  await createProject(page, "Quiet");
  await expect(page.getByRole("button", { name: /AI/ })).toHaveCount(0);
  expect(files.filter((f) => f.includes("ai-online"))).toEqual([]);
  expect(service.asked).toEqual([]);
});

test("is set up, tested, switched off and removed", async ({ page, service }) => {
  const dialog = await openSetup(page);
  expect((await look(page, "online-ai-setup-off")).join("\n")).toBe("");
  await expect(dialog.getByText("Rune adds no charge")).toBeVisible();
  await connect(page, service);
  expect(service.asked.map((a) => a.path)).toEqual(["/v1/models"]);
  await dialog.getByLabel("Model").selectOption("small-model");
  service.answers.push({ value: { ok: true } });
  await dialog.getByRole("button", { name: "Test" }).click();
  await expect(dialog.getByRole("status")).toHaveText("It works. 1,000 tokens used.");
  expect((await look(page, "online-ai-setup-on")).join("\n")).toBe("");
  expect(service.asked[1]).toMatchObject({ key: `Bearer ${KEY}`, body: { model: "small-model" } });

  service.answers.push({ value: null, status: 400 });
  await dialog.getByRole("button", { name: "Test" }).click();
  await expect(dialog.getByRole("status")).toHaveText("The service refused: No, …");
  expect(service.asked).toHaveLength(3);

  const everything = await page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((d) => d.name);
    return JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, names]);
  });
  expect(everything).not.toContain(KEY);

  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(dialog.getByRole("status")).toContainText("removed");
  await page.reload();
  await expect(await openSetup(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("drafts a page, translates it, and takes both back", async ({ page, service }) => {
  // Two screens are looked at in every width and theme.
  test.setTimeout(180_000);
  await switchOn(page, service);
  await project(page, "Bakery");
  await page.getByRole("button", { name: "Online AI" }).click();
  await panel(page).getByLabel("What is the page about?").fill("A bakery in Leeds");
  service.answers.push({ value: PAGE });
  await panel(page).getByRole("button", { name: "Ask" }).click();
  await expect(panel(page).getByText("Suggested")).toBeVisible();
  await expect(canvas(page).locator("body > *")).toHaveCount(0);
  expect((await look(page, "online-ai-page")).join("\n")).toBe("");
  await panel(page).getByRole("button", { name: "Apply" }).click();
  await expect(canvas(page).locator("body > *")).toHaveCount(4);
  await expect(canvas(page).getByText("Bread at your door by seven")).toBeVisible();

  await panel(page).getByLabel("Task").selectOption("translate");
  await panel(page).getByLabel("Language").fill("French");
  const asked = () => JSON.parse(service.asked.at(-1)?.body.messages[1].content);
  service.answers.push({ value: { texts: [{ id: "e1", text: "Miette" }] } });
  await panel(page).getByRole("button", { name: "Ask" }).click();
  await expect(panel(page).getByText("Miette", { exact: true })).toBeVisible();
  expect(asked().content.length).toBeGreaterThan(8);
  expect((await look(page, "online-ai-words")).join("\n")).toBe("");
  await panel(page).getByRole("button", { name: "Apply" }).click();
  await expect(canvas(page).getByText("Miette").first()).toBeVisible();
  await undo(page);
  await expect(canvas(page).getByText("Miette")).toHaveCount(0);
  await undo(page);
  await expect(canvas(page).locator("body > *")).toHaveCount(0);
  await page.getByRole("button", { name: "Redo" }).click();
  await waitSaved(page);
  await page.reload();
  await expect(canvas(page).locator("body > *")).toHaveCount(4);
  // The key is gone, the choice is not.
  await page.getByRole("button", { name: "Online AI" }).click();
  await expect(panel(page).getByText("Enter your key again")).toBeVisible();
});

test("can be stopped, and says so when the service fails", async ({ page, service }) => {
  await switchOn(page, service);
  await project(page, "Stop");
  await page.getByRole("button", { name: "Online AI" }).click();
  await panel(page).getByLabel("What is the page about?").fill("A bakery");
  service.answers.push({ value: PAGE, hold: true });
  await panel(page).getByRole("button", { name: "Ask" }).click();
  await expect(panel(page).getByText(/^Writing/)).toBeVisible();
  await panel(page).getByRole("button", { name: "Stop" }).click();
  await expect(panel(page).getByRole("button", { name: "Ask" })).toBeVisible();
  await expect.poll(() => service.closed).toBe(1);

  const before = service.asked.length;
  service.answers.push({ value: null, status: 529 });
  await panel(page).getByRole("button", { name: "Ask" }).click();
  await expect(panel(page).getByRole("alert")).toHaveText(
    "The service has a problem at the moment.",
  );
  expect(service.asked).toHaveLength(before + 1);
  await expect(canvas(page).locator("body > *")).toHaveCount(0);
});

test("shows the pictures before sending them", async ({ page, service }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showOpenFilePicker: undefined });
  });
  await switchOn(page, service);
  await project(page, "Pictures");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = 800;
    const ctx = c.getContext("2d");
    if (!ctx) return "";
    ctx.fillStyle = "#b5651d";
    ctx.fillRect(0, 0, 1600, 800);
    return c.toDataURL("image/png").split(",")[1] ?? "";
  });
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "loaf.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await page.getByRole("button", { name: /^Insert loaf/ }).click();
  await expect(canvas(page).locator("img").first()).toBeVisible();
  await page.getByRole("button", { name: "Online AI" }).click();
  await panel(page).getByLabel("Task").selectOption("alt");
  const before = service.asked.length;
  await panel(page).getByRole("button", { name: "Ask" }).click();
  await panel(page).getByText("What is sent").click();
  await expect(panel(page).getByAltText("To be sent").first()).toBeVisible();
  expect((await look(page, "online-ai-pictures")).join("\n")).toBe("");
  expect(service.asked).toHaveLength(before);
  service.answers.push({
    value: { pictures: [{ id: "e1", alt: "A brown loaf", decorative: false }] },
  });
  await panel(page).getByRole("button", { name: "Send" }).click();
  await panel(page).getByRole("button", { name: "Apply" }).click();
  await expect(canvas(page).getByAltText("A brown loaf")).toBeVisible();
  const parts = service.asked.at(-1)?.body.messages[1].content;
  expect(parts[0].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
});
