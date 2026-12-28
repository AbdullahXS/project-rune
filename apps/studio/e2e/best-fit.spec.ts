/**
 * Best fit, trying in place and "Used before", with answers made up here: no source is asked. The
 * pictures are drawn by the browser and encoded as the sources encode theirs.
 */
import { expect, type Page, test } from "@playwright/test";
import { canvas, undo, waitSaved } from "./helpers.ts";

const HEADERS = { "access-control-allow-origin": "*" };

/** A picture with a calm side and a busy side, as a JPEG of the given width. */
async function picture(page: Page, calm: "light" | "dark", width: number, quality: number) {
  const url = await page.evaluate(
    ([calm, width, quality]) => {
      const c = document.createElement("canvas");
      c.width = width as number;
      c.height = Math.round((width as number) * 0.6);
      const g = c.getContext("2d")!;
      const [w, h] = [c.width, c.height];
      g.fillStyle = calm === "light" ? "#f2ede4" : "#10141c";
      g.fillRect(0, 0, w, h);
      // Large shapes, so that two pictures differ to the eye and to the hash.
      g.fillStyle = calm === "light" ? "#9db8c9" : "#5b3a29";
      g.beginPath();
      g.arc(w * (calm === "light" ? 0.8 : 0.25), h * 0.35, h * 0.3, 0, Math.PI * 2);
      g.fill();
      g.fillRect(w * (calm === "light" ? 0.55 : 0.6), h * 0.7, w * 0.3, h * 0.3);
      for (let i = 0; i < 260; i++) {
        const x = calm === "light" ? 0.55 + ((i * 37) % 100) / 230 : ((i * 37) % 100) / 210;
        g.fillStyle = i % 2 ? "#000000" : "#ffffff";
        g.fillRect(x * w, (((i * 53) % 100) / 100) * h, w / 60, h / 36);
      }
      return c.toDataURL("image/jpeg", quality as number);
    },
    [calm, width, quality] as const,
  );
  return Buffer.from(url.split(",")[1]!, "base64");
}

async function serve(page: Page) {
  await page.goto("/");
  const files = new Map<string, Buffer>();
  for (const calm of ["dark", "light"] as const) {
    files.set(`thumb-${calm}`, await picture(page, calm, 330, 0.6));
    files.set(`full-${calm}`, await picture(page, calm, 1400, 0.92));
  }
  const info = (calm: string) => ({
    mime: "image/jpeg",
    width: 1400,
    height: 840,
    thumburl: `https://thumb.wikimedia.org/thumb-${calm}.jpg`,
    descriptionurl: `https://commons.wikimedia.org/wiki/File:${calm}.jpg`,
    extmetadata: { LicenseShortName: { value: "CC0" }, License: { value: "cc0" } },
  });
  await page.route("https://commons.wikimedia.org/w/api.php**", (route) => {
    const title = new URL(route.request().url()).searchParams.get("titles");
    const pages = title
      ? [{ imageinfo: [{ url: `https://upload.wikimedia.org/full-${title.slice(5, -4)}.jpg` }] }]
      : ["dark", "light"].map((calm, i) => ({
          index: i + 1,
          title: `File:${calm}.jpg`,
          imageinfo: [info(calm)],
        }));
    return route.fulfill({ headers: HEADERS, json: { query: { pages } } });
  });
  await page.route(/https:\/\/(thumb|upload)\.wikimedia\.org\/.*/, (route) => {
    const name = new URL(route.request().url()).pathname.slice(1, -4);
    return route.fulfill({ headers: HEADERS, contentType: "image/jpeg", body: files.get(name)! });
  });
  // The second source is down: the first must still answer.
  await page.route("https://collectionapi.metmuseum.org/**", (route) => route.abort());
}

/** A square post with a frame, and words over the frame's left side. */
async function design(page: Page, name: string, frameTool: "frame" | "picture") {
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByRole("textbox", { name: "Name" }).fill(name);
  await page.getByRole("dialog").getByText("Social media", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  const board = canvas(page).locator("section");
  await expect(board).toHaveCSS("width", "1080px");
  await expect(page.getByRole("button", { name: "Insert" })).toBeVisible();
  const box = (await board.boundingBox())!;
  const at = (x: number, y: number) =>
    [box.x + (x * box.width) / 1080, box.y + (y * box.height) / 1080] as const;
  const drag = async () => {
    await page.mouse.move(...at(90, 90));
    await page.mouse.down();
    await page.mouse.move(...at(990, 630), { steps: 6 });
    await page.mouse.up();
  };
  if (frameTool === "frame") {
    await page.keyboard.press("f");
    await drag();
    await expect(board.locator("> [data-rune-id]")).toHaveCount(1);
  } else {
    // The picture tool asks for a file for the box that was drawn.
    await page.keyboard.press("i");
    const chooser = page.waitForEvent("filechooser");
    await drag();
    await (await chooser).setFiles({
      name: "old.jpg",
      mimeType: "image/jpeg",
      buffer: await picture(page, "dark", 500, 0.9),
    });
    await expect(board.locator("img")).toHaveCount(1);
  }
  await page.keyboard.press("t");
  await page.mouse.click(...at(130, 300));
  await page.keyboard.type("Fresh bread today");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // A corner of the frame that the words do not cover selects the frame.
  await page.mouse.click(...at(940, 580));
  return { board };
}

async function search(page: Page) {
  await page.getByRole("button", { name: "Find", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Find" });
  await sheet.getByRole("searchbox", { name: "Search words" }).fill("bread");
  await sheet.getByRole("button", { name: "Search online" }).click();
  return sheet;
}

const tries = (sheet: import("@playwright/test").Locator, name: string) =>
  sheet.getByRole("button", { name: `Try ${name}` });

test("best fit, trying in a frame, one undo step, and used before", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "showOpenFilePicker");
  });
  await serve(page);
  const { board } = await design(page, "Bakery spring", "frame");
  const frame = board.locator("> [data-rune-id]").first();

  let sheet = await search(page);
  const best = sheet.getByRole("region", { name: "Best fit" });
  const tiles = best.getByRole("listitem");
  await expect(tiles).toHaveCount(2);
  // Dark words: the picture that is light and calm on the left leads, though it came second.
  await expect(tiles.first()).toContainText("light");
  await expect(tiles.first()).toContainText("Text readable");
  await expect(tiles.nth(1)).toContainText("Text hard to read");
  await expect(best).toContainText("The Met");

  const background = () => frame.evaluate((el) => (el as HTMLElement).style.backgroundImage);
  await tries(sheet, "light").focus();
  await expect.poll(background).toContain("blob:");
  const first = await background();
  await expect(sheet.getByRole("searchbox", { name: "Search words" })).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect(tries(sheet, "dark")).toBeFocused();
  await expect.poll(background).not.toBe(first);
  await page.keyboard.press("Escape");
  await expect.poll(background).toBe("");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("searchbox", { name: "Search words" })).toBeVisible();
  // Nothing was stored: the next thing to undo is still the typing.
  await expect(frame).toHaveCSS("background-image", "none");

  await tries(sheet, "dark").focus();
  await tries(sheet, "light").focus();
  await expect.poll(background).toContain("blob:");
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(frame).toHaveCSS("background-image", /blob:/);
  await undo(page);
  await expect(frame).toHaveCSS("background-image", "none");
  await expect(canvas(page).getByText("Fresh bread today")).toBeVisible();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(frame).toHaveCSS("background-image", /blob:/);
  await waitSaved(page);

  // Another job on this device: the preview is a smaller, harder compressed copy of that file.
  const other = await design(page, "Cafe autumn", "picture");
  const image = other.board.locator("img");
  const old = await image.getAttribute("src");
  sheet = await search(page);
  const again = sheet.getByRole("region", { name: "Best fit" }).getByRole("listitem");
  await expect(again.first()).toContainText("Used before: Bakery spring");

  await tries(sheet, "light").focus();
  await expect(image).not.toHaveAttribute("src", old!);
  await page.keyboard.press("Escape");
  await expect(image).toHaveAttribute("src", old!);
  await tries(sheet, "light").focus();
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(image).toHaveCount(1);
  await expect(image).not.toHaveAttribute("src", old!);
  await undo(page);
  await expect(image).toHaveAttribute("src", old!);
});
