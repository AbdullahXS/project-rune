/**
 * Notices with Rune closed, on the built app with its real service worker. The server is answered here,
 * and so is the push service, which would be Google's: the browser itself then delivers the message.
 */
import type { BrowserContext, Page, Worker } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, waitSaved } from "./helpers.ts";

const SITE = "http://127.0.0.1:5181";
test.use({
  baseURL: SITE,
  // The whole browser without its window: the small one Playwright takes otherwise blocks all notices.
  channel: "chromium",
  permissions: ["notifications"],
  viewport: { width: 1280, height: 800 },
});

// Notices come from a server, so this browser is one that works with a server (ADR-0060).
test.beforeEach(({ context }) =>
  context.addInitScript(() => localStorage.setItem("rune.business.org", "o1")),
);

const ORG = "5d0f4a52-6f7e-4b0e-9a55-0c7a3f0c1a11";
const REVIEW = "7c1f4a52-6f7e-4b0e-9a55-0c7a3f0c1a22";
const NOTICE = "0b9a6c1e-3f6e-4c7a-9f63-5a0c2f6f7d11";
const now = "2026-12-31T09:00:00Z";
const user = { id: "u1", email: "ada@example.com", display_name: "Ada", email_verified: true };
const notice = {
  id: NOTICE,
  org_id: ORG,
  kind: "review.requested",
  title: "Your review is requested: Spring campaign",
  body: "",
  object_type: "review",
  object_id: REVIEW,
  read_at: null as string | null,
  created_at: now,
};

/** A server with one person signed in. `told` is what it was asked to change. */
async function server(page: Page, pushKey: string | null = "BKey") {
  const told: string[] = [];
  let signedIn = true;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(4);
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const no = (status: number) => json({ error: { code: "no", message: "No" } }, status);
    if (request.method() !== "GET") {
      told.push(`${path} ${request.postData() ?? ""}`.trim());
      if (path === "/auth/logout") signedIn = false;
      if (path === `/notifications/${NOTICE}/read`) return json({ ...notice, read_at: now });
      return path === "/auth/refresh" ? no(401) : route.fulfill({ status: 204 });
    }
    if (!signedIn && path !== "/capabilities") return no(401);
    if (path === "/auth/me") return json(user);
    if (path === "/capabilities")
      return json({ push_key: pushKey, email: true, sign_ups: "open", max_upload_bytes: 1e6 });
    if (path === "/orgs")
      return json([{ id: ORG, name: "Acme", slug: "acme", kind: "agency", role: "owner" }]);
    if (path === "/notifications/preferences")
      return json({ "review.requested": { in_app: true, email: true } });
    if (path === "/notifications") return json({ items: [notice], next_cursor: null });
    if (path === "/projects") return json({ items: [], next_cursor: null });
    return no(404);
  });
  return told;
}

/** The browser's own part up to the push service: an address, made here. */
const noPushService = (page: Page) =>
  page.addInitScript(() => {
    const at = "rune-test-subscription";
    const subscription = () =>
      localStorage.getItem(at) && {
        endpoint: "https://push.example/ada",
        toJSON: () => ({
          endpoint: "https://push.example/ada",
          keys: { p256dh: "public", auth: "secret" },
        }),
        unsubscribe: async () => localStorage.removeItem(at) === undefined,
      };
    Object.assign(PushManager.prototype, {
      getSubscription: async () => subscription() || null,
      subscribe: async (options: PushSubscriptionOptionsInit) => {
        localStorage.setItem(at, String(options.applicationServerKey));
        return subscription();
      },
    });
  });

/** What a push service does, done by the browser: the worker is woken with this message. */
async function deliver(context: BrowserContext, page: Page, message: unknown) {
  const cdp = await context.newCDPSession(page);
  const found = new Promise<string>((resolve) =>
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const own = registrations.find((r) => r.scopeURL === `${SITE}/` && !r.isDeleted);
      if (own) resolve(own.registrationId);
    }),
  );
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: SITE,
    registrationId: await found,
    data: JSON.stringify(message),
  });
  await cdp.detach();
}

const onScreen = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications()).map((n) => ({
      title: n.title,
      body: n.body,
      data: n.data,
    }));
  });

/** A click on the notice. Only a real one may open a window, so the address asked for is noted. */
const click = (worker: Worker) =>
  worker.evaluate(async () => {
    const scope = globalThis as unknown as {
      registration: ServiceWorkerRegistration;
      clients: { openWindow: (url: string) => Promise<null> };
      dispatchEvent: (event: Event) => boolean;
    };
    const opened: string[] = [];
    Object.defineProperty(scope.clients, "openWindow", {
      configurable: true,
      value: async (url: string) => {
        opened.push(url);
        return null;
      },
    });
    const [notification] = await scope.registration.getNotifications();
    const event = new Event("notificationclick");
    const work: Promise<unknown>[] = [];
    Object.defineProperties(event, {
      notification: { value: notification },
      waitUntil: { value: (p: Promise<unknown>) => work.push(p) },
    });
    scope.dispatchEvent(event);
    await Promise.all(work);
    return opened;
  });

async function workerOf(context: BrowserContext, page: Page): Promise<Worker> {
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  const worker = context.serviceWorkers().find((w) => w.url() === `${SITE}/sw.js`);
  if (!worker) throw new Error("There is no service worker");
  return worker;
}

test("switched on in the account, a notice arrives and a click opens the very place", async ({
  page,
  context,
}, info) => {
  await noPushService(page);
  const told = await server(page);
  await page.goto("/studio#/b/account/notifications");
  const toggle = page.getByRole("switch", { name: "On this device, also when Rune is closed" });
  await expect(toggle).not.toBeChecked();
  expect(told.filter((t) => t.startsWith("/push"))).toEqual([]);
  await workerOf(context, page); // a first visit stores the whole app before anything can be asked
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  expect(told.filter((t) => t.startsWith("/push"))).toEqual([
    '/push/browsers {"endpoint":"https://push.example/ada","keys":{"p256dh":"public","auth":"secret"}}',
  ]);
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: info.outputPath(`switch-${colorScheme}.png`) });
  }

  // What the server sends (tests/integration/test_push.py), with something nobody asked for.
  const worker = await workerOf(context, page);
  await deliver(context, page, { id: NOTICE, title: notice.title, url: "https://evil.example" });
  await expect
    .poll(() => onScreen(page))
    .toEqual([{ title: notice.title, body: "", data: { id: NOTICE } }]);

  // The window at hand is used, the notice is read, and Back does not lead through it again.
  expect(await click(worker)).toEqual([]);
  await expect(page).toHaveURL(`${SITE}/studio#/b/${ORG}/reviews/${REVIEW}`);
  expect(told).toContain(`/notifications/${NOTICE}/read`);
  expect(await onScreen(page)).toEqual([]);
  await page.goBack();
  await expect(page).toHaveURL(/#\/b\/account\/notifications$/);
  await expect(toggle).toBeChecked();
});

test("a click with a design open leaves it alone and opens a window of its own", async ({
  page,
  context,
}) => {
  await noPushService(page);
  await server(page);
  await createProject(page, "Unfinished");
  await waitSaved(page);
  // At the address people have it, where the worker does ask the window.
  await page.goto(`/studio${new URL(page.url()).hash}`);
  await expect(canvas(page).locator("body")).toBeAttached(); // empty, so not "visible"
  const editor = page.url();
  expect(editor).toMatch(/\/studio#\/p\/.+/);
  const worker = await workerOf(context, page);
  await deliver(context, page, { id: NOTICE, title: notice.title });
  await expect.poll(async () => (await onScreen(page)).length).toBe(1);
  const place = `/studio#/b/notice/${NOTICE}`;
  expect(await click(worker)).toEqual([place]);
  expect(page.url()).toBe(editor);

  // That window, from nothing: it leads to the place as well.
  const second = await context.newPage();
  await noPushService(second);
  await server(second);
  await second.goto(place);
  await expect(second).toHaveURL(`${SITE}/studio#/b/${ORG}/reviews/${REVIEW}`);
});

test("signing out ends the notices of this browser", async ({ page, context }) => {
  await noPushService(page);
  await server(page);
  await page.goto("/studio#/b/account/notifications");
  const toggle = page.getByRole("switch", { name: "On this device, also when Rune is closed" });
  await workerOf(context, page); // a first visit stores the whole app before anything can be asked
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await deliver(context, page, { id: NOTICE, title: notice.title });
  await expect.poll(async () => (await onScreen(page)).length).toBe(1);

  await page.getByRole("button", { name: "Account: Ada" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to work with others" })).toBeVisible();
  await expect.poll(async () => (await onScreen(page)).length).toBe(0);
  const left = () => page.evaluate(() => Object.keys(localStorage));
  await expect
    .poll(left)
    .not.toEqual(expect.arrayContaining([expect.stringMatching(/notices|subscription/)]));
});

test("a server without a key shows the reason in place of the switch", async ({ page }) => {
  await server(page, null);
  await page.goto("/studio#/b/account/notifications");
  await expect(page.getByText("This server sends no notices when Rune is closed.")).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
});
