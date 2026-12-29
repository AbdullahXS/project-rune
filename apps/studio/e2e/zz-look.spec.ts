import { test } from "@playwright/test";
import { createProject, insertSection } from "./helpers.ts";

const OUT = process.env.LOOK_OUT as string;
for (const scheme of ["dark", "light"] as const)
  for (const width of [1600, 390])
    test(`${scheme} ${width}`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.emulateMedia({ colorScheme: scheme });
      const shot = (name: string) =>
        page.screenshot({ path: `${OUT}/${name}-${scheme}-${width}.png` });
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await page.getByRole("button", { name: "New project" }).first().click();
      for (const kind of ["Video", "3D", "Motion graphics"]) {
        await page.getByRole("dialog").getByText(kind, { exact: true }).click();
        await page.waitForTimeout(12_000);
        await shot(`new-${kind.toLowerCase().replace(/ .*/, "")}`);
      }
      await page.setViewportSize({ width: 1600, height: 900 });
      await createProject(page, "Look");
      await insertSection(page, "Hero");
      await page.setViewportSize({ width, height: 900 });
      const open = async (name: string) => {
        const b = page.getByRole("button", { name, exact: true }).first();
        await b.evaluate((e) => (e as HTMLElement).click());
      };
      await open("Mock-ups");
      await page.waitForTimeout(15_000);
      await shot("mockups");
      await page.keyboard.press("Escape");
      await open("Find");
      const find = page.getByRole("dialog", { name: "Find" });
      for (const tab of ["Music", "Sounds"]) {
        const t = find.getByText(tab, { exact: true }).first();
        if (await t.count()) await t.click();
        await page.waitForTimeout(3000);
        await shot(tab.toLowerCase());
      }
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 1600, height: 900 });
      await page.getByRole("button", { name: "More panels" }).click();
      await page.getByRole("menuitem", { name: "Create", exact: true }).click();
      const create = page.getByRole("dialog", { name: "Create" });
      await create.getByRole("button", { name: "QR code" }).click();
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(1500);
      await shot("qr");
      await page.setViewportSize({ width: 1600, height: 900 });
      await create.getByRole("button", { name: "Place", exact: true }).click();
      await page.waitForTimeout(800);
      await shot("qr-placed");
      await page.getByRole("tab", { name: "Assets" }).click();
      await page.getByRole("button", { name: "Shape library" }).click();
      const library = page.getByRole("dialog", { name: "Shapes and icons" });
      for (const look of ["Outline", "Solid", "Two-tone"]) {
        await library.getByRole("radio", { name: look }).click();
        await page.waitForTimeout(1500);
        await page.setViewportSize({ width, height: 900 });
        await shot(`library-${look.toLowerCase()}`);
        await page.setViewportSize({ width: 1600, height: 900 });
      }
      await page.keyboard.press("Escape");
      const film = page.getByRole("region", { name: "Compositions" });
      await film.getByRole("button", { name: "New composition" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
      await page.waitForTimeout(3000);
      await page.setViewportSize({ width, height: 900 });
      await open("Parts");
      await page.waitForTimeout(12_000);
      await shot("parts");
    });
