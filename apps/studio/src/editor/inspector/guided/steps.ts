/** The steps of Guided: which ones an element has, what belongs to each, and the one last used. */
import type { NodeType, RuneNode, StyleKey, StyleTarget } from "@rune/document";
import {
  Crop,
  LayoutGrid,
  type LucideIcon,
  PaintBucket,
  Play,
  Ruler,
  Smartphone,
  Sparkles,
  Square,
  Type,
} from "lucide-react";
import { createStore, useStore } from "zustand";
import type { Hue } from "../../controls/marks.ts";
import { pasteGroup } from "../looks.ts";

export const STEPS = [
  { id: "look", label: "Look", hue: "paint", icon: Sparkles },
  { id: "words", label: "Words", hue: "text", icon: Type },
  { id: "colour", label: "Colour", hue: "paint", icon: PaintBucket },
  { id: "shape", label: "Shape", hue: "draw", icon: Square },
  { id: "space", label: "Space", hue: "arrange", icon: Ruler },
  { id: "arrangement", label: "Arrange", hue: "arrange", icon: LayoutGrid },
  { id: "picture", label: "Picture", hue: "media", icon: Crop },
  { id: "movement", label: "Movement", hue: "motion", icon: Play },
  { id: "phone", label: "Phone", hue: "parts", icon: Smartphone },
] as const satisfies readonly { id: string; label: string; hue: Hue; icon: LucideIcon }[];
export type StepId = (typeof STEPS)[number]["id"];

/** What the step is for, said in full above it. */
export const STEP_TITLE: Record<StepId, string> = {
  look: "Whole look",
  words: "Words",
  colour: "Colour",
  shape: "Corners, border and shadow",
  space: "Space and size",
  arrangement: "Arrangement",
  picture: "Picture",
  movement: "Movement",
  phone: "Phone version",
};

const CONTAINER: StepId[] = [
  "look",
  "colour",
  "shape",
  "space",
  "arrangement",
  "movement",
  "phone",
];
const WORDS: StepId[] = ["look", "words", "colour", "shape", "space", "movement", "phone"];
const BY_TYPE: Record<NodeType, StepId[]> = {
  root: ["look", "words", "colour", "space"],
  section: CONTAINER,
  frame: CONTAINER,
  text: WORDS,
  heading: WORDS,
  button: WORDS,
  link: WORDS,
  image: ["look", "picture", "shape", "space", "movement", "phone"],
  icon: ["shape", "space", "movement", "phone"],
  vector: ["shape", "space", "movement", "phone"],
  divider: ["colour", "space", "phone"],
  instance: ["space", "movement", "phone"],
};
/** Where a person most likely wants to begin. */
const FIRST: Partial<Record<NodeType, StepId>> = {
  text: "words",
  heading: "words",
  image: "picture",
};

/** Only what every selected element can do. */
export function stepsFor(types: readonly NodeType[], sizes: boolean): StepId[] {
  const [first, ...rest] = types.map((t) => BY_TYPE[t]);
  return (first ?? []).filter(
    (s) => rest.every((list) => list.includes(s)) && (s !== "phone" || sizes),
  );
}

/** The remembered step where it applies, else the natural beginning. */
export function stepShown(
  steps: readonly StepId[],
  remembered: string | null,
  type: NodeType,
): StepId | undefined {
  const first = FIRST[type];
  return steps.find((s) => s === remembered) ?? (first && steps.includes(first) ? first : steps[0]);
}

const KEY = "rune.guided-step";
const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const memory = createStore<{ step: string | null }>(() => ({ step: stored() }));
export const useRemembered = () => useStore(memory, (s) => s.step);
export function remember(step: StepId): void {
  memory.setState({ step });
  try {
    localStorage.setItem(KEY, step);
  } catch {
    // It still holds until the window closes.
  }
}

const SHADES = new Set(["boxShadow", "filter", "hiddenEffects"]);
/** The style properties a step decides, at the ordinary size. */
export function belongs(step: StepId, key: StyleKey): boolean {
  const group = pasteGroup(key);
  switch (step) {
    case "look":
      return (
        ["Text", "Fill", "Stroke", "Corners"].includes(group) ||
        SHADES.has(key) ||
        key.startsWith("padding")
      );
    case "words":
      return group === "Text";
    case "colour":
      return group === "Fill" || key === "color" || key === "textGradient";
    case "shape":
      return group === "Corners" || group === "Stroke" || SHADES.has(key);
    case "space":
      return key.startsWith("padding") || group === "Size" || /gap$/i.test(key);
    case "arrangement":
      return group === "Layout";
    case "picture":
      return ["filter", "objectFit", "objectPosition", "clipShape"].includes(key);
    default:
      return false;
  }
}

/** Where a step writes besides the ordinary look. */
export const targetsOf = (step: StepId, now: StyleTarget): StyleTarget[] =>
  step === "phone"
    ? ["mobile"]
    : step === "movement"
      ? ["hover", "pressed", "focus", "disabled"]
      : [now];

/** Elements that are the same kind of thing: a heading of the same level, another button. */
export const isAlike = (a: RuneNode, b: RuneNode): boolean =>
  a.type === b.type &&
  (a.type !== "heading" || b.type !== "heading" || a.props.level === b.props.level);
