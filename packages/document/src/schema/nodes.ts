import { z } from "zod";
import { ContentsSchema } from "./editorial.ts";
import { FormSchema } from "./form.ts";
import { BindingsSchema, InteractionsSchema } from "./interactions.ts";
import { ModeChoiceSchema } from "./modes.ts";
import { AssetIdSchema, ComponentIdSchema, NodeIdSchema, SafeHrefSchema } from "./primitives.ts";
import { NodeRulesSchema } from "./rules.ts";
import { MotionSpecSchema, StyleSetSchema } from "./style.ts";
import { TableSchema } from "./table.ts";
import { MAX_TEXT, TextRunsSchema } from "./text.ts";

export const NODE_TYPES = [
  "root",
  "section",
  "frame",
  "text",
  "heading",
  "image",
  "button",
  "link",
  "vector",
  "icon",
  "divider",
  "instance",
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

const PlainText = z.string().max(10000);

const PartOverrideSchema = z.strictObject({
  text: PlainText.optional(),
  href: SafeHrefSchema.optional(),
  assetId: AssetIdSchema.optional(),
  hidden: z.boolean().optional(),
});

/** Per-instance changes to one node of the component: its text, link, asset or visibility. */
export const InstanceOverrideSchema = PartOverrideSchema.extend({
  /** For a part that is itself an instance: the component shown there instead. */
  componentId: ComponentIdSchema.optional(),
  /** Changes inside that component. */
  parts: z.record(NodeIdSchema, PartOverrideSchema).optional(),
});
export type InstanceOverride = z.infer<typeof InstanceOverrideSchema>;

export const FilmSchema = z.strictObject({
  assetId: AssetIdSchema,
  /** Begins by itself, then always without sound. */
  autoplay: z.boolean().optional(),
  loop: z.boolean().optional(),
  sound: z.boolean().optional(),
  controls: z.boolean().optional(),
});
export type Film = z.infer<typeof FilmSchema>;

/** The part of the source that is shown, as fractions of its width and height. */
export const CropSchema = z
  .strictObject({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0.001).max(1),
    height: z.number().min(0.001).max(1),
  })
  // A little room for fractions that do not add up exactly in floating point.
  .refine((c) => c.x + c.width <= 1.000001 && c.y + c.height <= 1.000001, {
    message: "The crop reaches outside the picture",
  });
export type Crop = z.infer<typeof CropSchema>;

export const NODE_PROPS_SCHEMAS = {
  root: z.strictObject({}),
  section: z.strictObject({
    tag: z.enum(["section", "header", "footer", "nav", "main", "aside"]).optional(),
  }),
  frame: z.strictObject({
    tag: z.enum(["div", "ul", "ol", "li", "article", "figure", "nav", "aside"]).optional(),
    /** Draws a table, or a table of contents, instead of children. */
    table: TableSchema.optional(),
    contents: ContentsSchema.optional(),
    /** Draws a contact form instead of children. */
    form: FormSchema.optional(),
  }),
  text: z.strictObject({
    text: z.string().max(MAX_TEXT),
    tag: z.enum(["p", "span", "small", "blockquote", "figcaption", "li"]).optional(),
    /** Formatted ranges of `text`. */
    runs: TextRunsSchema.optional(),
    /** Every line becomes an item of a list. */
    list: z.enum(["bullet", "number"]).optional(),
    /** Its lines stand on the baseline grid of the page. */
    onGrid: z.literal(true).optional(),
    /** Divide words, or never. Unset, linked text decides by its column. */
    hyphenate: z.boolean().optional(),
  }),
  heading: z.strictObject({
    text: z.string().max(500),
    level: z.number().int().min(1).max(6),
    runs: TextRunsSchema.optional(),
    onGrid: z.literal(true).optional(),
  }),
  /** Non-destructive edits of the placed picture: cropped first, then flipped, then turned. */
  image: z.strictObject({
    assetId: AssetIdSchema.nullable(),
    crop: CropSchema.optional(),
    flip: z
      .strictObject({ horizontal: z.boolean().optional(), vertical: z.boolean().optional() })
      .optional(),
    turn: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
    /** Degrees to level the horizon; the picture grows just enough to fill its crop. */
    straighten: z.number().min(-45).max(45).optional(),
    /** Column of the project's data that names the picture of each record. */
    field: z.string().min(1).max(100).optional(),
    /** Footage that plays in place of the picture where something can move (ADR-0057). */
    film: FilmSchema.optional(),
  }),
  button: z.strictObject({
    label: z.string().max(200),
    href: SafeHrefSchema.optional(),
    variant: z.enum(["primary", "secondary", "ghost"]).optional(),
    /** Cannot be used; its link is left out. */
    disabled: z.boolean().optional(),
    /** A vector shown beside the label. With an empty label, give the node an `a11y.label`. */
    icon: z
      .strictObject({ assetId: AssetIdSchema, side: z.enum(["start", "end"]).optional() })
      .optional(),
  }),
  link: z.strictObject({
    text: z.string().max(500),
    href: SafeHrefSchema,
    newTab: z.boolean().optional(),
  }),
  vector: z.strictObject({ assetId: AssetIdSchema.nullable() }),
  icon: z.strictObject({ assetId: AssetIdSchema.nullable() }),
  divider: z.strictObject({}),
  /** Renders a component's node tree. Overrides are keyed by the component's node ids. */
  instance: z.strictObject({
    componentId: ComponentIdSchema,
    overrides: z.record(NodeIdSchema, InstanceOverrideSchema).optional(),
  }),
} as const satisfies Record<NodeType, z.ZodType>;

export type NodeProps<T extends NodeType> = z.infer<(typeof NODE_PROPS_SCHEMAS)[T]>;

/** Props a freshly inserted node gets before the caller's props are merged over them. */
export const DEFAULT_PROPS: { [T in NodeType]: NodeProps<T> } = {
  root: {},
  section: { tag: "section" },
  frame: {},
  text: { text: "" },
  heading: { text: "", level: 2 },
  image: { assetId: null },
  button: { label: "Button" },
  link: { text: "Link", href: "#" },
  vector: { assetId: null },
  icon: { assetId: null },
  divider: {},
  // Always supplied by the caller; an empty id fails validation on purpose.
  instance: { componentId: "" },
};

export const A11ySchema = z.strictObject({
  label: z.string().max(300).optional(),
  alt: z.string().max(1000).optional(),
  decorative: z.boolean().optional(),
});
export type A11y = z.infer<typeof A11ySchema>;

/** The most elements one container holds directly. */
export const MAX_CHILDREN = 2000;

export const AnchorSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);

const baseShape = {
  id: NodeIdSchema,
  parentId: NodeIdSchema.nullable(),
  children: z.array(NodeIdSchema).max(MAX_CHILDREN),
  name: z.string().max(120).optional(),
  hidden: z.boolean().optional(),
  /** Locked nodes (and their descendants) cannot be changed by AI operations. */
  locked: z.boolean().optional(),
  style: StyleSetSchema,
  motion: MotionSpecSchema.optional(),
  a11y: A11ySchema.optional(),
  /** HTML id for in-page links (`#pricing`). Unique within a page. */
  anchor: AnchorSchema.optional(),
  /** Token modes for this element and everything in it. On a page's root, for the page. */
  modes: ModeChoiceSchema.optional(),
  interactions: InteractionsSchema.optional(),
  bind: BindingsSchema.optional(),
  rules: NodeRulesSchema.optional(),
  /** Keeps its place on the screen while the page scrolls under it, like a bar at the bottom. */
  stays: z.literal(true).optional(),
  /** On a child of an instance: the slot of the component whose contents it takes the place of. */
  fills: NodeIdSchema.optional(),
};

const nodeOf = <T extends NodeType>(type: T) =>
  z.strictObject({ ...baseShape, type: z.literal(type), props: NODE_PROPS_SCHEMAS[type] });

export const NodeSchema = z.discriminatedUnion("type", [
  nodeOf("root"),
  nodeOf("section"),
  nodeOf("frame"),
  nodeOf("text"),
  nodeOf("heading"),
  nodeOf("image"),
  nodeOf("button"),
  nodeOf("link"),
  nodeOf("vector"),
  nodeOf("icon"),
  nodeOf("divider"),
  nodeOf("instance"),
]);
export type RuneNode = z.infer<typeof NodeSchema>;

/** What an instance holds are the elements that fill its slots. */
export const fillsSlot = (
  parent: NodeType,
  child: { type: NodeType; fills?: string | undefined },
) =>
  parent === "instance" &&
  child.fills !== undefined &&
  child.type !== "root" &&
  child.type !== "section";

/** Containment rules. Pages hold sections; sections and frames hold content; the rest are leaves. */
export function canContain(parent: NodeType, child: NodeType): boolean {
  if (child === "root") return false;
  // Whether a given instance fits (section component or not) needs the document: instanceIssues().
  if (child === "instance") return isContainerType(parent);
  if (parent === "root") return child === "section";
  if (parent === "section" || parent === "frame") return child !== "section";
  return false;
}

export const isContainerType = (t: NodeType) => t === "root" || t === "section" || t === "frame";
