/** Paste only some of a copied look, and hold two looks of one element side by side. */
import {
  type Operation,
  type RuneNode,
  STYLE_STATES,
  STYLE_TARGETS,
  type StyleSet,
  type StyleTarget,
} from "@rune/document";
import { replaceTarget } from "./states/state-model.ts";

export const PASTE_GROUPS = [
  "Text",
  "Fill",
  "Stroke",
  "Corners",
  "Effects",
  "Spacing",
  "Layout",
  "Size",
  "Position",
  "States",
  "Tablet and mobile",
] as const;
export type PasteGroup = (typeof PASTE_GROUPS)[number];

const RULES: readonly [RegExp, PasteGroup][] = [
  [/^border.*Radius$/, "Corners"],
  [/^(border|outline)/, "Stroke"],
  [/^background/, "Fill"],
  [/^(padding|margin)/, "Spacing"],
  [/(width|height)$|^(aspectRatio|objectFit|objectPosition)$/i, "Size"],
  [/^(position|top|right|bottom|left|pin|zIndex)$/, "Position"],
  [/^(display|flex|justify|align|grid|gap$|rowGap|columnGap|overflow$|order$)/, "Layout"],
  [
    /^(boxShadow|opacity|transition|transform|filter|backdropBlur|mixBlendMode|clipShape|hiddenEffects)$/,
    "Effects",
  ],
];

export function pasteGroup(key: string): PasteGroup {
  if (key === "lineHeight") return "Text";
  return RULES.find(([rule]) => rule.test(key))?.[1] ?? "Text";
}

const targetGroup = (target: StyleTarget): PasteGroup | null =>
  target === "base"
    ? null
    : (STYLE_STATES as readonly string[]).includes(target)
      ? "States"
      : "Tablet and mobile";

/** What a copied look has to offer. */
export function groupsIn(style: StyleSet): PasteGroup[] {
  const found = new Set<PasteGroup>();
  for (const target of STYLE_TARGETS) {
    const keys = Object.keys(style[target] ?? {});
    const group = targetGroup(target);
    if (group && keys.length > 0) found.add(group);
    if (!group) for (const key of keys) found.add(pasteGroup(key));
  }
  return PASTE_GROUPS.filter((g) => found.has(g));
}

/** Gives an element the chosen parts; everything else about it stays. */
export function pasteParts(
  node: Pick<RuneNode, "id" | "style">,
  source: StyleSet,
  groups: ReadonlySet<PasteGroup>,
): Operation[] {
  return STYLE_TARGETS.flatMap((target) => {
    const kind = targetGroup(target);
    if (kind && !groups.has(kind)) return [];
    const wanted = (key: string) => kind === "States" || groups.has(pasteGroup(key));
    const own = Object.entries(node.style[target] ?? {}).filter(([k]) => !wanted(k));
    const given = Object.entries(source[target] ?? {}).filter(([k]) => wanted(k));
    return replaceTarget(node, target, Object.fromEntries([...own, ...given])) ?? [];
  });
}

/** Swaps the whole look at once. */
export const wear = (node: Pick<RuneNode, "id" | "style">, style: StyleSet): Operation[] =>
  STYLE_TARGETS.flatMap((target) => replaceTarget(node, target, style[target] ?? {}) ?? []);
