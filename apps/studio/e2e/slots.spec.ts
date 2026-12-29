import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, test } from "./fixtures.ts";
import { advancedMode, canvas, undo, waitSaved } from "./helpers.ts";
import { importProject } from "./import-project.ts";
import { look } from "./look.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;

/** A page with a card, a tag and a text outside of them; both are components, without a slot. */
async function openCards(page: Page, more: Operation[] = []) {
  const base = createDocument({ name: "Cards", ids: sequentialIds() });
  const root = base.pages[base.pageOrder[0] as string]?.rootId as string;
  const made = commit(
    base,
    [
      op("node.insert", {
        parentId: root,
        node: {
          type: "section",
          id: "n_section01",
          name: "Offers",
          style: {
            base: {
              display: "flex",
              flexDirection: "column",
              gap: 24,
              paddingTop: 48,
              paddingRight: 48,
              paddingBottom: 48,
              paddingLeft: 48,
            },
          },
          children: [
            {
              type: "frame",
              id: "n_card00001",
              name: "Card",
              style: {
                base: {
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                  paddingTop: 24,
                  paddingRight: 24,
                  paddingBottom: 24,
                  paddingLeft: 24,
                  borderRadius: 12,
                  backgroundColor: "#eef2f0",
                },
              },
              children: [
                { type: "heading", id: "n_cardhead1", props: { text: "Weekend", level: 2 } },
                {
                  type: "frame",
                  id: "n_cardbody1",
                  name: "Body",
                  style: {
                    base: { display: "flex", flexDirection: "column", gap: 8, minHeight: 60 },
                  },
                  children: [{ type: "text", id: "n_cardtext1", props: { text: "Usual words" } }],
                },
              ],
            },
            { type: "text", id: "n_tag000001", name: "Tag", props: { text: "New" } },
            { type: "text", id: "n_loose0001", props: { text: "Loose words" } },
          ],
        },
      }),
      op("component.create", { nodeId: "n_card00001", componentId: "c_card00001", name: "Card" }),
      op("component.create", { nodeId: "n_tag000001", componentId: "c_tag000001", name: "Tag" }),
      op("node.insert", {
        parentId: "n_section01",
        node: { type: "instance", id: "n_second001", props: { componentId: "c_card00001" } },
      }),
      ...more,
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  await page.goto("/");
  await importProject(page, made.doc);
  // The first opening loads the whole editor, which a busy computer takes its time for.
  await expect(page.locator('iframe[title="Page preview"]')).toBeVisible({ timeout: 60_000 });
}

test("slots: a copy of a component holds elements of its own", async ({ page }) => {
  test.setTimeout(240_000);
  await openCards(page);
  await advancedMode(page);
  const frame = canvas(page);
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  const headings = frame.getByRole("heading", { name: "Weekend" });
  const layer = (name: string) =>
    page.getByRole("row").filter({ has: page.getByText(name, { exact: true }) });

  // The body of the card becomes a slot.
  await headings.first().click();
  await page.getByRole("button", { name: "Edit component" }).click();
  await layer("Body").click();
  await inspector.getByRole("button", { name: "Add property" }).click();
  await page.getByRole("menuitem", { name: "Slot for elements" }).click();
  const naming = page.getByRole("dialog");
  await naming.getByRole("textbox", { name: "Name" }).fill("Content");
  await naming.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Selected part is set by Content" }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Done" }).click();

  // One copy is filled with a button and another component; the other stays as it is.
  await headings.nth(1).click();
  await expect(inspector.getByText("As in the component")).toBeVisible();
  await inspector.getByRole("button", { name: "Add to Content" }).click();
  await page.getByRole("menuitem", { name: "Button", exact: true }).click();
  await expect(frame.getByText("Usual words")).toHaveCount(1);
  await expect(frame.getByRole("button")).toHaveCount(1);
  await headings.nth(1).click();
  await inspector.getByRole("button", { name: "Add to Content" }).click();
  await page.getByRole("menuitem", { name: "Tag", exact: true }).click();
  await expect(frame.getByText("New", { exact: true })).toHaveCount(2);

  // What is outside goes in when it is dropped on an element there.
  await layer("Loose words").dragTo(layer("Button").last(), { targetPosition: { x: 60, y: 2 } });
  await headings.nth(1).click();
  const inside = inspector.getByRole("list", { name: "In Content" });
  await expect(inside.getByRole("button")).toHaveCount(3);
  await expect(inside.getByRole("button").first()).toHaveText("Loose words");
  await expect(inside.getByRole("button").last()).toHaveText("Tag");
  expect(await look(page, "slots", { widths: [390, 1440] })).toEqual([]);

  // The list leads to the element, which is changed like any other.
  await inside.getByRole("button", { name: "Loose words" }).click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("My own words");
  await expect(frame.getByText("My own words")).toBeVisible();
  await waitSaved(page);
  await page.reload();
  // First that the project is open, however slow the computer is; then what is in it.
  await expect(headings).toHaveCount(2, { timeout: 60_000 });
  await expect(frame.getByText("My own words")).toBeVisible();
  await expect(frame.getByText("Usual words")).toHaveCount(1);

  // The same without waiting: what was not stored yet is put aside and comes back.
  await headings.nth(1).click();
  await inside.getByRole("button", { name: "My own words" }).click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Changed at the last moment");
  await expect(frame.getByText("Changed at the last moment")).toBeVisible();
  await page.reload();
  await expect(headings).toHaveCount(2, { timeout: 60_000 });
  await expect(frame.getByText("Changed at the last moment")).toBeVisible();

  // Back to the component's own content, and undone.
  await headings.nth(1).click();
  await inspector.getByRole("button", { name: "Reset Content" }).click();
  await expect(frame.getByText("Usual words")).toHaveCount(2);
  await expect(frame.getByText("Changed at the last moment")).toHaveCount(0);
  await undo(page);
  await expect(frame.getByText("Changed at the last moment")).toBeVisible();
});

test("slots: drawing on a slot puts the element into it", async ({ page }) => {
  await openCards(page);
  await advancedMode(page);
  const frame = canvas(page);
  await frame.getByRole("heading", { name: "Weekend" }).first().click();
  await page.getByRole("button", { name: "Edit component" }).click();
  await page
    .getByRole("row")
    .filter({ has: page.getByText("Body", { exact: true }) })
    .click();
  await page.getByRole("button", { name: "Add property" }).click();
  await page.getByRole("menuitem", { name: "Slot for elements" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Done" }).click();

  await page.keyboard.press("Escape");
  await page.keyboard.press("b");
  await frame.getByText("Usual words").first().click();
  await expect(frame.getByText("Usual words")).toHaveCount(1);
  const parent = frame.getByRole("button").locator("xpath=..");
  await expect(parent).toHaveAttribute("data-rune-part", "n_cardbody1");
});

test("slots: a print PDF has what fills a slot, the default of an empty one, and a component in one", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  const fills = "n_cardbody1";
  const copy = (id: string, children: object[]) =>
    op("node.insert", {
      parentId: "n_section01",
      node: { type: "instance", id, props: { componentId: "c_card00001" }, children },
    });
  await openCards(page, [
    op("componentSet.create", { setId: "t_card00001", componentIds: ["c_card00001"] }),
    op("componentSet.addProperty", {
      setId: "t_card00001",
      name: "Content",
      kind: "slot",
      parts: [fills],
    }),
    op("page.update", {
      pageId: createDocument({ name: "Cards", ids: sequentialIds() }).pageOrder[0],
      artboard: { width: 800, height: 1000 },
    }),
    copy("n_filled001", [
      { type: "text", id: "n_own000001", props: { text: "Filled here" }, fills },
    ]),
    copy("n_tagged001", [
      { type: "instance", id: "n_tagin0001", props: { componentId: "c_tag000001" }, fills },
    ]),
  ]);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("radio", { name: "Print PDF" }).check();
  const saved = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("button", { name: "Export file" }).click();
  const bytes = await readFile((await (await saved).path())!);
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  const { items } = await (await pdf.getPage(1)).getTextContent();
  const words = items.map((i) => ("str" in i ? i.str : "")).join("");
  const times = (text: string) => words.replace(/\s/g, "").split(text).length - 1;
  expect(times("Weekend")).toBe(4);
  // Two copies are as the component is.
  expect(times("Usualwords")).toBe(2);
  expect(times("Filledhere")).toBe(1);
  // Once by itself and once in the slot.
  expect(times("New")).toBe(2);
});
