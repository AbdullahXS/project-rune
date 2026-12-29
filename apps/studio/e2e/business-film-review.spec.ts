/**
 * A film under review: made by Rune, watched on a phone without an account, commented on at an
 * exact time, settled from the time line of the film, and approved in the second round.
 */
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import {
  commit,
  createComposition,
  createLayer,
  type Layer,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { CSRF, json, newOwner, photo } from "./business-helpers.ts";

test.skip(!process.env.RUNE_BUSINESS_E2E, "needs the backend: use business.playwright.config.ts");
test.setTimeout(420_000);
test.use({ actionTimeout: 20_000 });

const run = `f${Date.now().toString(36)}`;
const COLOURS = ["#c0392b", "#2980b9", "#27ae60"];

/** Three seconds in three colours, with subtitles beside the picture. */
function withFilm(doc: RuneDocument): RuneDocument {
  const comp = createComposition({ name: "Spot", duration: 3, fps: 25, width: 640, height: 360 });
  const layers = COLOURS.map((fill, i) =>
    createLayer(comp, "shape", {
      name: `Part ${i + 1}`,
      start: i,
      end: i + 1,
      props: { size: { v: [640, 360] }, fill: { v: fill } },
    }),
  ) as Layer[];
  const words = createLayer(comp, "captions", {
    name: "Subtitles",
    end: 3,
    props: { burn: false, cues: [{ start: 0, end: 2.5, text: "Open house on Sunday" }] },
  }) as Layer;
  const made = commit(
    doc,
    [
      { type: "composition.add", params: { composition: comp } },
      { type: "layer.add", params: { compositionId: comp.id, layers: [...layers, words] } },
    ] as Operation[],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}

/** The colour in the middle of the film as the page shows it now. */
const colourIn = (page: Page, name: string) =>
  page.locator(`video[aria-label="${name}"]`).evaluate(async (video: HTMLVideoElement) => {
    if (video.seeking) await new Promise((done) => video.addEventListener("seeked", done));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(video, video.videoWidth / 2, video.videoHeight / 2, 1, 1, 0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
    return r > g && r > b ? "red" : b > r && b > g ? "blue" : "green";
  });

/** Address and Referer of everything a browser asks for from now on. */
function requestsOf(context: BrowserContext) {
  const seen: Promise<{ url: string; referer: string }>[] = [];
  context.on("request", (r) => {
    const url = r.url();
    seen.push(
      r.allHeaders().then(
        (h) => ({ url, referer: h.referer ?? "" }),
        () => ({ url, referer: r.headers().referer ?? "" }),
      ),
    );
  });
  return seen;
}

test("a client watches a film, says what to change and when, and approves the next round", async ({
  page,
  browser,
}) => {
  const { org, api } = await newOwner(page, `ida-${run}@example.com`, "Ida Film", "Studio South");
  const dialog = page.getByRole("dialog");
  const post = <T>(url: string, data: object) =>
    json<T>(page.request.post(url, { headers: CSRF, data }));
  const workspace = await post<{ id: string }>(`${api}/workspaces`, { name: "Films" });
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
  await change(withFilm);

  // The film is made here, sent, and only then is anybody asked to watch it.
  await page.goto(`${org}/reviews`);
  await page.getByRole("button", { name: "Start review" }).click();
  await dialog.getByRole("combobox", { name: "Project" }).selectOption({ label: "Open house" });
  await dialog.getByRole("button", { name: "Continue" }).click();
  await expect(dialog.getByRole("checkbox", { name: /Spot/ })).toBeChecked();
  await dialog.getByRole("textbox", { name: /Clients/ }).fill("Cleo Hart <cleo@example.com>");
  await photo(page, "film-start");
  await dialog.getByRole("button", { name: "Start review" }).click();
  const issued = dialog.getByRole("textbox", { name: /^Link for/ });
  await expect(issued).toBeVisible({ timeout: 150_000 });
  const link = await issued.inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.locator("video")).toBeVisible();

  // On a phone, without an account.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const client = await phone.newPage();
  const asked = [requestsOf(phone), requestsOf(page.context())];
  await client.goto(link);
  const film = client.getByRole("region", { name: "Spot" });
  const video = film.locator("video");
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(2);
  expect(await colourIn(client, "Spot")).toBe("red");
  const words = () =>
    video.evaluate((v: HTMLVideoElement) => {
      const track = v.textTracks[0];
      const cue = track?.activeCues?.[0] as VTTCue | undefined;
      return [track?.mode, track?.cues?.length ?? 0, cue?.text ?? ""];
    });
  await expect.poll(async () => (await words()).slice(0, 2)).toEqual(["showing", 1]);

  // It plays and stops by keyboard, and moves by single frames and by seconds.
  const time = film.getByRole("slider", { name: "Time" });
  await film.getByRole("button", { name: "Play" }).focus();
  await client.keyboard.press("Enter");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.2);
  await film.getByRole("button", { name: "Pause" }).click();
  await time.focus();
  for (let i = 0; i < 4; i++) await client.keyboard.press("Shift+ArrowLeft");
  await client.keyboard.press("Shift+ArrowRight");
  await client.keyboard.press("ArrowRight");
  await expect(time).toHaveAttribute("aria-valuetext", "0:01 of 0:03");
  expect(await colourIn(client, "Spot")).toBe("blue");
  await expect.poll(words).toEqual(["showing", 1, "Open house on Sunday"]);
  await photo(client, "film-client-phone");
  await film.getByRole("button", { name: "Subtitles" }).click();
  expect((await words())[0]).toBe("hidden");
  await film.getByRole("button", { name: "Subtitles" }).click();

  // One comment at a moment, one over a range.
  await film.getByRole("button", { name: "Comment at 0:01" }).click();
  await client.getByRole("textbox", { name: "Comment at 0:01" }).fill("This blue is too cold");
  await client.getByRole("button", { name: "Add comment" }).click();
  await expect(film.getByRole("button", { name: "Comment 1 at 0:01" })).toBeVisible();
  await film.getByRole("button", { name: "Start a range" }).click();
  await time.focus();
  await client.keyboard.press("Shift+ArrowRight");
  await film.getByRole("button", { name: "Comment to 0:02" }).click();
  await client
    .getByRole("textbox", { name: "Comment at 0:01 to 0:02" })
    .fill("Let this part breathe");
  await client.getByRole("button", { name: "Add comment" }).click();
  await expect(film.getByRole("button", { name: "Comment 2 at 0:01" })).toBeVisible();
  const wide = await client.evaluate(() => document.documentElement.scrollWidth);
  expect(wide, "nothing runs off the side of a phone").toBeLessThanOrEqual(390);
  // Choosing a comment brings its moment back.
  await time.focus();
  for (let i = 0; i < 4; i++) await client.keyboard.press("Shift+ArrowLeft");
  await client.getByRole("button", { name: "2 · 0:01 to 0:02" }).click();
  await expect(time).toHaveAttribute("aria-valuetext", "0:01 of 0:03");
  await photo(client, "film-client-comments");
  await client.getByRole("textbox", { name: /Note to the team/ }).fill("Two small things");
  await client.getByRole("button", { name: "Request changes" }).click();
  await expect(client.getByText("Your request for changes is recorded")).toBeVisible();

  // The team sees both on the film, and on the ruler of the film in the Studio.
  await page.reload();
  const team = page.getByRole("region", { name: "Spot" });
  await expect(team.getByRole("button", { name: "Comment 1 at 0:01" })).toBeVisible();
  await team.getByRole("button", { name: "Comment 1 at 0:01" }).click();
  await photo(page, "film-team");
  await page.goto(`${org}/projects`);
  await page.getByRole("button", { name: "Open Open house" }).click();
  await page.getByRole("region", { name: "Compositions" }).getByRole("button").nth(1).click();
  const mark = page.getByRole("button", { name: "2 comments at 0:01" });
  await expect(mark).toBeVisible();
  await photo(page, "film-timeline");
  await mark.click();
  const cold = dialog.getByRole("region", { name: "Cleo Hart at 0:01", exact: true });
  await expect(cold.getByText("This blue is too cold")).toBeVisible();
  await expect(dialog.getByText("Let this part breathe")).toBeVisible();
  await photo(page, "film-comment");
  await cold.getByRole("button", { name: "Resolve" }).click();
  await expect(cold).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(mark).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Cleo Hart at 0:01 to 0:02: Let this part breathe" }),
  ).toBeVisible();

  // The second round has its own film; the first one plays beside it.
  await change((doc) => {
    const next = structuredClone(doc);
    for (const comp of Object.values(next.compositions ?? {}))
      for (const layer of Object.values(comp.layers))
        if (layer.type === "shape" && layer.name === "Part 2")
          (layer.props as { fill: { v: string } }).fill.v = COLOURS[2] as string;
    return next;
  });
  await page.goto(`${org}/reviews`);
  await page.getByRole("combobox", { name: "Review status" }).selectOption("");
  await page.getByRole("link", { name: /Open house review/ }).click();
  await page.getByRole("button", { name: "New round" }).click();
  await dialog.getByRole("button", { name: "Start round" }).click();
  await expect(issued).toBeVisible({ timeout: 150_000 });
  const second = await issued.inputValue();
  await dialog.getByRole("button", { name: "Done" }).click();
  await client.goto(second);
  await client.getByRole("combobox", { name: "Compare with" }).selectOption("With round 1");
  await expect(client.locator('video[aria-label="Round 1"]')).toBeVisible();
  await time.focus();
  await client.keyboard.press("Shift+ArrowRight");
  await client.keyboard.press("ArrowRight");
  await expect.poll(() => colourIn(client, "Spot")).toBe("green");
  await expect.poll(() => colourIn(client, "Round 1")).toBe("blue");
  await photo(client, "film-compare-phone");
  await client.setViewportSize({ width: 1440, height: 900 });
  await photo(client, "film-compare");
  await client.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(client.getByText("Your approval is recorded")).toBeVisible();

  // Withdrawn while the page is open: the next part of the film is refused.
  const seen = await Promise.all(asked.map((requests) => Promise.all(requests)));
  const playing = seen[0]?.findLast(({ url }) => url.includes("/play/"))?.url as string;
  const next = () =>
    client.evaluate(async (url) => {
      const r = await fetch(url, { headers: { Range: "bytes=100-199" } });
      return [r.status, r.ok ? (await r.arrayBuffer()).byteLength : 0];
    }, playing);
  expect(await next()).toEqual([206, 100]);
  await page.getByRole("button", { name: "Revoke link for Cleo Hart" }).click();
  await expect(page.getByText(/revoked/)).toBeVisible();
  expect(await next()).toEqual([404, 0]);

  // Every film came by a ticket, and no request told where it was made from with a secret in it.
  for (const requests of seen) {
    const tickets = requests.flatMap(({ url }) => /\/play\/([^/?]+)/.exec(url)?.[1] ?? []);
    expect(tickets.length).toBeGreaterThan(0);
    const links = [link, second].map((l) => l.split("/").at(-1) as string);
    for (const secret of [...tickets, ...links])
      expect(requests.filter((r) => r.referer.includes(secret))).toEqual([]);
  }
  await phone.close();
});
