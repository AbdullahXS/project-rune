/** UI/UX kits: several linked frames with shared components, at the chosen device size. */
import { createId, type IdFactory, type NodeSpec, type RuneDocument } from "@rune/document";
import { getEntry } from "../catalog.ts";
import { type ProjectOptions, planFrames } from "../options.ts";
import { Scene } from "../scene.ts";
import { resolveTheme } from "../theme.ts";
import { analytics } from "./analytics.ts";
import { banking } from "./banking.ts";
import { chat } from "./chat.ts";
import { crm } from "./crm.ts";
import { fitness } from "./fitness.ts";
import { food } from "./food.ts";
import { createUi, type Screens } from "./kit.ts";
import { onboarding } from "./onboarding.ts";
import { rail } from "./rail.ts";
import { rota } from "./rota.ts";
import { shop } from "./shop.ts";
import { system } from "./system.ts";
import { wireframe } from "./wireframe.ts";

export const UI_SCREENS: Readonly<Record<string, Screens>> = {
  "ui-banking": banking,
  "ui-food": food,
  "ui-design-system": system,
  "ui-wireframe": wireframe,
  "ui-onboarding": onboarding,
  "ui-crm": crm,
  "ui-shop": shop,
  "ui-chat": chat,
  "ui-fitness": fitness,
  "ui-analytics": analytics,
  "ui-rail": rail,
  "ui-rota": rota,
};

/** Frames that open over a screen, and how high they are at the size of a phone. */
const SHEETS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "ui-food": { added: 348 },
};

const GAP = 120;

export function createUiProject(
  id: string,
  options: ProjectOptions & { ids?: IdFactory },
): RuneDocument {
  const entry = getEntry(id);
  const screens = UI_SCREENS[id];
  if (!entry || entry.kind !== "ui" || !screens) throw new Error(`Unknown UI kit "${id}"`);
  const phone = entry.layout === "phone";
  const { width, height } =
    options.size ?? (phone ? { width: 393, height: 852 } : { width: 1440, height: 900 });
  const scene = new Scene(resolveTheme(entry.look, options), options.ids ?? createId);
  const planned = planFrames(entry, options.include);
  const hrefs = new Map(planned.map((f) => [f.key, `/${f.slug}`]));
  // A sheet that would come first has nothing to open over, so there it is a screen.
  const high = (key: string) => (hrefs.get(key) === "/" ? undefined : SHEETS[id]?.[key]);
  const sheets = new Map(planned.filter((f) => high(f.key)).map((f) => [f.key, scene.ids("p")]));
  const ui = createUi(scene, width, height, hrefs, sheets);
  const perRow = width > 600 ? 2 : 4;
  const sections: NodeSpec[] = planned.map((f) => screens[f.key]!(ui));
  return scene.document(
    {
      name: options.name,
      kind: "ui",
      now: options.now,
      ...(SHEETS[id] && { device: { width, height } }),
    },
    planned.map((f, i) => ({
      name: f.name,
      slug: f.slug,
      width,
      height: high(f.key) ?? height,
      ...(sheets.has(f.key) && {
        id: sheets.get(f.key),
        overlay: { position: "bottom", backdrop: { color: "#000000", opacity: 0.5 } } as const,
      }),
      position: { x: (i % perRow) * (width + GAP), y: Math.floor(i / perRow) * (height + GAP) },
      sections: [sections[i]!],
    })),
  );
}
