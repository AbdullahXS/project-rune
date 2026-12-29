/**
 * What the link of a review gives to a stranger. The design holds things the client is not to see:
 * another page, a hidden layer, the names of layers and files, a colour nobody uses, and the
 * hidden halves of pictures. Every answer of the server is kept and searched for them.
 */
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { commit, type Operation, type RuneDocument } from "@rune/document";
import { CSRF, json, newOwner, photo } from "./business-helpers.ts";
import { PLACE } from "./pdf-designs.ts";
import { halves } from "./pdf-tools.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");
test.setTimeout(300_000);
test.use({ actionTimeout: 20_000 });

const run = `v${Date.now().toString(36)}`;
const NEVER = {
  "a word of another page": "Pricing-draft-2031",
  "the name of that page": "Unreleased",
  "a word of a hidden layer": "Hidden-discount-40",
  "the name of a layer": "Note-client-is-late",
  "a file name": "harbour-villa-owner-meyer",
  "an unused colour": "#c0ffee",
  "a word outside the frame": "Off-the-frame-7",
  "a word nobody can see": "Transparent-word-9",
};

interface Stored {
  sha256: string;
  key: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
}

/** A photo whose left half is magenta and which says where it was taken. */
const photograph = (page: Page) =>
  page.evaluate(
    async (place) => {
      const canvas = new OffscreenCanvas(800, 400);
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#ff00ff";
      g.fillRect(0, 0, 400, 400);
      g.fillStyle = "#1b998b";
      g.fillRect(400, 0, 400, 400);
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 });
      const plain = new Uint8Array(await blob.arrayBuffer());
      const note = [...new TextEncoder().encode("Exif\0\0MM\0*\0\0\0\b\0\0\0\0\0\0"), ...place];
      const size = note.length + 2;
      return [0xff, 0xd8, 0xff, 0xe1, size >> 8, size & 255, ...note, ...plain.subarray(2)];
    },
    [...PLACE],
  );

function design(doc: RuneDocument, stored: Stored): RuneDocument {
  const pageId = doc.pageOrder[0] as string;
  const root = doc.pages[pageId]?.rootId as string;
  const asset = {
    id: "a_harbour00001",
    kind: "image",
    name: `${NEVER["a file name"]}.jpg`,
    origin: "upload",
    storage: stored,
  };
  const words = (text: string, name?: string, base: object = {}) => ({
    type: "text",
    ...(name && { name }),
    props: { text },
    style: { base: { fontSize: 24, ...base } },
  });
  const picture = (props: object, base: object) => ({
    type: "image",
    props: { assetId: asset.id, ...props },
    style: { base },
    a11y: { alt: "The harbour" },
  });
  const made = commit(
    doc,
    [
      { type: "asset.add", params: { asset } },
      {
        type: "token.upsert",
        params: { group: "color", key: "unused", value: { value: "#c0ffee", role: "accent" } },
      },
      {
        type: "node.insert",
        params: {
          parentId: root,
          node: {
            type: "section",
            style: { base: { width: "100%", minHeight: 900, position: "relative" } },
            children: [
              words("Spring by the sea", NEVER["the name of a layer"]),
              // Cut by its box, by its crop, as a background, and by what is around it.
              picture(
                {},
                { width: 300, height: 300, objectFit: "cover", objectPosition: { x: 100, y: 50 } },
              ),
              picture(
                { crop: { x: 0.55, y: 0, width: 0.4, height: 1 } },
                { width: 200, height: 200, objectFit: "cover" },
              ),
              {
                type: "frame",
                style: { base: { width: 200, height: 100, overflow: "hidden" } },
                children: [
                  picture({}, { width: 400, maxWidth: 400, height: 200, marginLeft: -200 }),
                ],
              },
              // Pushed out of its frame altogether: the client gets an empty picture.
              {
                type: "frame",
                style: { base: { width: 200, height: 100, overflow: "hidden" } },
                children: [picture({}, { width: 200, height: 100, marginLeft: -200 })],
              },
              {
                type: "frame",
                style: {
                  base: { width: 200, height: 40, overflow: "hidden", position: "relative" },
                },
                children: [
                  words(NEVER["a word outside the frame"], undefined, {
                    position: "absolute",
                    top: 200,
                  }),
                ],
              },
              words(NEVER["a word nobody can see"], undefined, { opacity: 0 }),
              { ...words(NEVER["a word of a hidden layer"]), hidden: true },
            ],
          },
        },
      },
      {
        type: "page.add",
        params: {
          pageId: "p_unreleased001",
          rootId: "n_unreleased001",
          name: NEVER["the name of that page"],
          slug: "unreleased",
        },
      },
      {
        type: "node.insert",
        params: {
          parentId: "n_unreleased001",
          node: { type: "section", children: [words(NEVER["a word of another page"])] },
        },
      },
    ] as unknown as Operation[],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(`${made.error.message} ${JSON.stringify(made.error)}`);
  return made.doc;
}

/** Every answer the server gives to this browser, as it came. */
function answersTo(context: BrowserContext) {
  const answers = new Map<string, Promise<Buffer>>();
  context.on("response", (r) => {
    const url = r.url();
    if (url.includes("/share/"))
      answers.set(
        url,
        r.body().catch(() => Buffer.alloc(0)),
      );
  });
  return answers;
}

test("a review link gives away nothing that is not shown", async ({ page, browser }) => {
  const { org, api } = await newOwner(page, `vera-${run}@example.com`, "Vera Lund", "Studio North");
  const dialog = page.getByRole("dialog");
  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const workspace = await post<{ id: string }>(`${api}/workspaces`, { name: "Sea" });
  const project = await post<{ id: string }>(`${api}/projects`, {
    name: "Harbour",
    workspace_id: workspace.id,
  });
  const taken = Buffer.from(await photograph(page));
  expect(taken.includes(PLACE)).toBe(true);
  const stored = await json<Stored>(
    page.request.post(`/api/projects/${project.id}/assets`, {
      headers: CSRF,
      multipart: { file: { name: "a.jpg", mimeType: "image/jpeg", buffer: taken } },
    }),
  );
  const url = `/api/projects/${project.id}`;
  const change = async (edit: (doc: RuneDocument) => RuneDocument) => {
    const now = await json<{ revision: number; document: RuneDocument }>(page.request.get(url));
    await json(
      page.request.put(`${url}/document`, {
        headers: CSRF,
        data: { base_revision: now.revision, document: edit(now.document) },
      }),
    );
  };
  await change((doc) => design(doc, stored));

  await page.goto(`${org}/reviews`);
  await page.getByRole("button", { name: "Start review" }).click();
  await dialog.getByRole("combobox", { name: "Project" }).selectOption({ label: "Harbour" });
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("checkbox", { name: "Unreleased" }).uncheck();
  await dialog.getByRole("textbox", { name: /Clients/ }).fill("Cleo Hart <cleo@example.com>");
  await photo(page, "review-pages");
  await dialog.getByRole("button", { name: "Start review" }).click();
  const issued = dialog.getByRole("textbox", { name: /^Link for/ });
  await expect(issued).toBeVisible({ timeout: 90_000 });
  const first = await issued.inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();

  const stranger = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const answers = answersTo(stranger);
  const client = await stranger.newPage();
  await client.goto(first);
  const shown = client.frameLocator(".dv iframe");
  await expect(shown.getByText("Spring by the sea")).toBeVisible();
  await expect(shown.locator("img").first()).toBeVisible();
  // The page looks as it does for the team.
  const looks = async (who: Page, pictures: boolean[]) => {
    const frame = who.locator(".dv iframe");
    await expect(frame).toBeVisible();
    await expect
      .poll(() =>
        frame.evaluate((f: HTMLIFrameElement) =>
          [...(f.contentDocument?.images ?? [])].map((i) => i.complete && i.naturalWidth > 1),
        ),
      )
      .toEqual(pictures);
    // Where each is seen: what is around it cuts it, and a client's picture arrives cut already.
    return frame.evaluate(async (f: HTMLIFrameElement) => {
      const doc = f.contentDocument!;
      await doc.fonts.ready;
      return [...doc.querySelectorAll("p, img, section")]
        .filter((el) => getComputedStyle(el).opacity !== "0")
        .flatMap((el) => {
          let { left, top, right, bottom } = el.getBoundingClientRect();
          for (let up = el.parentElement; up && up !== doc.body; up = up.parentElement) {
            if (getComputedStyle(up).overflowX === "visible") continue;
            const by = up.getBoundingClientRect();
            [left, top] = [Math.max(left, by.left), Math.max(top, by.top)];
            [right, bottom] = [Math.min(right, by.right), Math.min(bottom, by.bottom)];
          }
          if (right - left < 1 || bottom - top < 1) return [];
          return [[el.localName, ...[left, top, right, bottom].map(Math.round)].join(" ")];
        });
    });
  };
  const theirs = await looks(client, [true, true, true, false]);
  expect(theirs.length).toBe(5);
  expect(theirs).toEqual(await looks(page, [true, true, true, true]));
  await photo(client, "review-client");

  // They comment on a place, and get the next round.
  await client.getByRole("button", { name: "Pin a comment" }).click();
  await client.getByRole("button", { name: "Choose where the comment goes" }).press("Enter");
  await client.getByRole("textbox", { name: /Comment/ }).fill("Larger, please");
  await client.getByRole("button", { name: "Add comment" }).click();
  await expect(client.getByText("Larger, please")).toBeVisible();
  await change((doc) => {
    const next = structuredClone(doc);
    for (const node of Object.values(next.nodes)) {
      const { props } = node as { props: { text?: string } };
      if (props.text === "Spring by the sea") props.text = "Summer by the sea";
      if (props.text === NEVER["a word of a hidden layer"]) props.text += "-again";
    }
    return next;
  });
  await page.getByRole("button", { name: "New round" }).click();
  // The page that was left out stays out.
  await expect(dialog.getByRole("checkbox", { name: "Unreleased" })).not.toBeChecked();
  await dialog.getByRole("button", { name: "Start round" }).click();
  await expect(issued).toBeVisible({ timeout: 90_000 });
  const second = await issued.inputValue();
  await client.goto("about:blank");
  await client.goto(second);
  await expect(client.getByRole("heading", { name: "Your earlier comments" })).toBeVisible();
  await client.getByRole("button", { name: "Before and after" }).click();
  await expect(client.locator(".pp iframe")).toHaveCount(2);
  await expect(client.getByText("Summer by the sea").first()).toBeVisible();
  await client.waitForLoadState("networkidle");
  await photo(client, "review-client-earlier");

  // The addresses of the old way, and the original by its hash, lead nowhere.
  const token = second.split("token=").at(-1) as string;
  for (const path of ["document", `assets/${stored.sha256}`, `files/${stored.sha256}`]) {
    const answer = await stranger.request.get(
      new URL(`/api/share/${token}/${path}`, page.url()).href,
    );
    expect(answer.status(), path).toBe(404);
  }

  const bodies = await Promise.all(
    [...answers].map(async ([at, body]) => [at, await body] as const),
  );
  expect(bodies.length).toBeGreaterThan(6);
  for (const [at, body] of bodies) {
    for (const [what, word] of Object.entries(NEVER))
      expect(
        body.toString("latin1").toLowerCase().includes(word.toLowerCase()),
        `${what}: ${at}`,
      ).toBe(false);
    expect(body.toString("latin1").includes(stored.sha256), `the hash: ${at}`).toBe(false);
    expect(body.includes(PLACE), `a place: ${at}`).toBe(false);
  }
  const pictures = bodies.filter(([at]) => /\/files\//.test(at)).map(([, body]) => body);
  const seen = await halves(client, pictures);
  expect(seen.length).toBeGreaterThan(0);
  for (const each of seen) {
    expect(each.hidden, "the hidden half of a picture").toBe(0);
    expect(each.shown).toBeGreaterThan(100);
  }
  await stranger.close();
});

test("a link from before is prepared by the team and works again", async ({ page, browser }) => {
  const { org, api } = await newOwner(page, `olaf-${run}@example.com`, "Olaf Berg", "Studio West");
  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const workspace = await post<{ id: string }>(`${api}/workspaces`, { name: "Old" });
  const project = await post<{ id: string }>(`${api}/projects`, {
    name: "Old poster",
    workspace_id: workspace.id,
  });
  await page.goto("/"); // Nobody of the team looks at the organisation now.
  const review = await post<{ id: string; links: { token: string }[] }>(`${api}/reviews`, {
    project_id: project.id,
    title: "Old poster",
    external: [{ name: "Cleo", email: "cleo@example.com" }],
  });
  const stranger = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const client = await stranger.newPage();
  const link = new URL(`/#/share?token=${review.links[0]?.token}`, page.url()).href;
  await client.goto(link);
  await expect(client.getByText("being prepared for you again")).toBeVisible();
  await expect(client.getByText("Questions? Ask Studio West.")).toBeVisible();
  await expect(client.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await photo(client, "review-waiting-client");

  await page.goto(`${org}/reviews`);
  await expect(page.getByText("A client link is waiting")).toBeVisible();
  await photo(page, "review-waiting-team");
  // It begins by itself after a moment; whoever does not want to wait presses the button.
  await page
    .getByRole("button", { name: "Prepare now" })
    .click({ timeout: 1000 })
    .catch(() => {});
  await expect(page.getByText("A client link is waiting")).toHaveCount(0, { timeout: 60_000 });
  await client.reload();
  await expect(client.locator(".dv iframe")).toBeVisible();
  await expect(client.getByRole("button", { name: "Approve" })).toBeVisible();
  await stranger.close();
});
