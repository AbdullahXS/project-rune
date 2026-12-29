import { z } from "zod";
import { ModeGroupIdSchema, ModeIdSchema } from "./modes.ts";
import { ColorValueSchema, PageIdSchema, SafeHrefSchema } from "./primitives.ts";

export const VariableIdSchema = z.string().regex(/^y_[A-Za-z0-9]{6,32}$/);
export const VariableValueSchema = z.union([
  z.string().max(500),
  z.number().min(-1e9).max(1e9),
  z.boolean(),
]);
export type VariableValue = z.infer<typeof VariableValueSchema>;

/** Something a page remembers while it is used. The type of its first value is its type. */
export const VariableSchema = z.strictObject({
  id: VariableIdSchema,
  name: z.string().min(1).max(60),
  value: VariableValueSchema,
});
export type Variable = z.infer<typeof VariableSchema>;

export const COMPARISONS = ["is", "is-not", "above", "below", "contains"] as const;
export type Comparison = (typeof COMPARISONS)[number];

export const TestSchema = z.strictObject({
  variable: VariableIdSchema,
  is: z.enum(COMPARISONS),
  value: VariableValueSchema,
});
export type Test = z.infer<typeof TestSchema>;

/** Data, not code: a flat list of comparisons, of which all or any must hold. */
export const ConditionSchema = z.strictObject({
  match: z.enum(["all", "any"]),
  tests: z.array(TestSchema).min(1).max(8),
});
export type Condition = z.infer<typeof ConditionSchema>;

export const SCREEN_TRANSITIONS = ["dissolve", "slide", "push"] as const;
/** How the next screen comes. A person who asked for less movement sees it change at once. */
export const ScreenTransitionSchema = z.strictObject({
  kind: z.enum(SCREEN_TRANSITIONS),
  /** The side a sliding or pushing screen comes from. Absent: the right. */
  from: z.enum(["left", "right", "top", "bottom"]).optional(),
  /** Milliseconds. */
  duration: z.number().int().min(0).max(5000),
  easing: z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]).optional(),
});
export type ScreenTransition = z.infer<typeof ScreenTransitionSchema>;

export const ActionSchema = z.discriminatedUnion("do", [
  z.strictObject({
    do: z.literal("go"),
    href: SafeHrefSchema,
    newTab: z.boolean().optional(),
    transition: ScreenTransitionSchema.optional(),
  }),
  z.strictObject({ do: z.literal("back") }),
  z.strictObject({
    do: z.literal("open"),
    pageId: PageIdSchema,
    transition: ScreenTransitionSchema.optional(),
  }),
  /** Shows another overlay in place of the one that is open. */
  z.strictObject({ do: z.literal("swap"), pageId: PageIdSchema }),
  z.strictObject({ do: z.literal("close") }),
  z.strictObject({
    do: z.literal("set"),
    variable: VariableIdSchema,
    value: VariableValueSchema,
  }),
  z.strictObject({
    do: z.literal("add"),
    variable: VariableIdSchema,
    by: z.number().min(-1e6).max(1e6),
  }),
  z.strictObject({ do: z.literal("toggle"), variable: VariableIdSchema }),
  z.strictObject({ do: z.literal("mode"), groupId: ModeGroupIdSchema, modeId: ModeIdSchema }),
]);
export type Action = z.infer<typeof ActionSchema>;

/** The first rule whose condition holds is carried out; the rest are left. */
export const RuleSchema = z.strictObject({
  when: ConditionSchema.optional(),
  actions: z.array(ActionSchema).max(10),
});
export type Rule = z.infer<typeof RuleSchema>;

const Rules = z.array(RuleSchema).min(1).max(10);
/** What an element does, by what sets it off. */
export const InteractionsSchema = z.strictObject({
  click: Rules.optional(),
  /** When the pointer comes over it. */
  hover: Rules.optional(),
  /** By itself, this many milliseconds after its screen appears. A page itself has only this one. */
  delay: z.strictObject({ after: z.number().int().min(0).max(60000), rules: Rules }).optional(),
});
export type Interactions = z.infer<typeof InteractionsSchema>;

/** Parts of an element that follow variables. */
export const BindingsSchema = z.strictObject({
  /** Shown only while this holds. */
  shown: ConditionSchema.optional(),
  /** Shows the variable's value in place of the element's own text. */
  text: VariableIdSchema.optional(),
});
export type Bindings = z.infer<typeof BindingsSchema>;

export const OVERLAY_POSITIONS = [
  "centre",
  "top",
  "right",
  "bottom",
  "left",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
  "trigger",
] as const;
export type OverlayPosition = (typeof OVERLAY_POSITIONS)[number];

/** Makes a page an overlay: shown on top of other pages, and not published on its own. */
export const OverlaySchema = z.strictObject({
  /** `trigger`: right below what was clicked, or above it where there is no room. */
  position: z.enum(OVERLAY_POSITIONS),
  /** Distance from the edge of the window, or from what was clicked. */
  offset: z.number().min(0).max(500).optional(),
  /** Width on a page without a fixed size. */
  width: z.number().int().min(100).max(4000).optional(),
  backdrop: z
    .strictObject({ color: ColorValueSchema, opacity: z.number().min(0).max(1) })
    .optional(),
  /** Both close it unless switched off. */
  closeOutside: z.boolean().optional(),
  closeEscape: z.boolean().optional(),
});
export type Overlay = z.infer<typeof OverlaySchema>;
