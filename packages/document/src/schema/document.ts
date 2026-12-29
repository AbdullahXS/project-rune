import { z } from "zod";
import { AssetSchema } from "./assets.ts";
import { ComponentSetIdSchema, ComponentSetSchema } from "./component-sets.ts";
import { CompositionIdSchema, CompositionSchema } from "./composition.ts";
import { VisualDNASchema } from "./dna.ts";
import { DataTableSchema, FlowIdSchema, FlowSchema, pageEditorialShape } from "./editorial.ts";
import { OverlaySchema, VariableIdSchema, VariableSchema } from "./interactions.ts";
import { LanguagesSchema, LanguageTagSchema } from "./languages.ts";
import { ModeGroupIdSchema, ModeGroupSchema } from "./modes.ts";
import { NodeSchema } from "./nodes.ts";
import { LibraryOriginSchema } from "./origin.ts";
import {
  AssetIdSchema,
  ComponentIdSchema,
  DocIdSchema,
  IsoDateTimeSchema,
  NodeIdSchema,
  PageIdSchema,
} from "./primitives.ts";
import { SceneIdSchema, SceneSchema } from "./scene.ts";
import { PageSizeSchema } from "./sizes.ts";

export const CURRENT_SCHEMA_VERSION = 1 as const;

export const SeoSchema = z.strictObject({
  title: z.string().max(120).optional(),
  description: z.string().max(320).optional(),
  ogImage: AssetIdSchema.optional(),
});

/** `""` is the home page. Otherwise lowercase kebab-case. */
export const SlugSchema = z.string().regex(/^(?:|[a-z0-9]+(?:-[a-z0-9]+)*)$/);

/** Fixed-size page for freeform graphics. Absent on responsive web pages. */
export const ArtboardSchema = z.strictObject({
  width: z.number().int().min(1).max(10000),
  height: z.number().int().min(1).max(10000),
});
export type Artboard = z.infer<typeof ArtboardSchema>;

/** Top-left corner of the page's frame on the project's shared canvas. */
export const PagePositionSchema = z.strictObject({
  x: z.number().int().min(-200000).max(200000),
  y: z.number().int().min(-200000).max(200000),
});
export type PagePosition = z.infer<typeof PagePositionSchema>;

const GuideList = z.array(z.number().min(-10000).max(20000)).max(100);
/** Ruler guides in page pixels: `x` are vertical lines, `y` horizontal ones. */
export const GuidesSchema = z.strictObject({ x: GuideList, y: GuideList });

/** Layout grid of a page, in page pixels. Absent: one that suits the page's width. */
export const LayoutGridSchema = z.strictObject({
  columns: z.number().int().min(1).max(24),
  gutter: z.number().int().min(0).max(500),
  margin: z.number().int().min(0).max(2000),
});
export type LayoutGrid = z.infer<typeof LayoutGridSchema>;

export const PageSchema = z.strictObject({
  id: PageIdSchema,
  name: z.string().min(1).max(120),
  slug: SlugSchema,
  rootId: NodeIdSchema,
  seo: SeoSchema.optional(),
  artboard: ArtboardSchema.optional(),
  guides: GuidesSchema.optional(),
  grid: LayoutGridSchema.optional(),
  position: PagePositionSchema.optional(),
  /** What the speaker says while this page is shown. Never part of an export. */
  notes: z.string().max(20_000).optional(),
  overlay: OverlaySchema.optional(),
  /** Set on a page that is one size of another. */
  size: PageSizeSchema.optional(),
  ...pageEditorialShape,
});
export type Page = z.infer<typeof PageSchema>;

/** A reusable node tree. `rootId` is a parentless node that is not a page root. */
export const ComponentSchema = z.strictObject({
  id: ComponentIdSchema,
  name: z.string().min(1).max(120),
  rootId: NodeIdSchema,
  from: LibraryOriginSchema.optional(),
});
export type RuneComponent = z.infer<typeof ComponentSchema>;

/** The kind of work a project is for, such as `photo` or `packaging`. The Studio knows the list. */
export const WorkspaceIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);

export const DocumentMetaSchema = z.strictObject({
  name: z.string().min(1).max(200),
  kind: z.enum(["website", "ui", "graphic"]),
  /** Decides which tools and panels are offered, never what the document may hold. */
  workspace: WorkspaceIdSchema.optional(),
  lang: LanguageTagSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
  seo: SeoSchema.optional(),
});

/** How the design is clicked through as an app. */
export const PrototypeSchema = z.strictObject({
  /** The screen it begins with. Absent: the first page. */
  startPageId: PageIdSchema.optional(),
  /** The screen of the device it is shown on, in pixels. What is longer scrolls. */
  device: z
    .strictObject({
      name: z.string().min(1).max(60).optional(),
      width: z.number().int().min(100).max(8000),
      height: z.number().int().min(100).max(8000),
    })
    .optional(),
});
export type Prototype = z.infer<typeof PrototypeSchema>;

export const DocumentSettingsSchema = z.strictObject({
  /** Max-width breakpoints (desktop-first). Integrity check requires tablet > mobile. */
  breakpoints: z.strictObject({
    tablet: z.number().int().min(600).max(1600),
    mobile: z.number().int().min(320).max(900),
  }),
  prototype: PrototypeSchema.optional(),
  /** In an organisation: the least role that may change or remove rules on objects. */
  rulesBy: z.enum(["creator", "manager", "admin", "owner"]).optional(),
});
export type DocumentSettings = z.infer<typeof DocumentSettingsSchema>;

export const DocumentSchema = z.strictObject({
  format: z.literal("rune"),
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  id: DocIdSchema,
  meta: DocumentMetaSchema,
  settings: DocumentSettingsSchema,
  dna: VisualDNASchema,
  pages: z.record(PageIdSchema, PageSchema),
  pageOrder: z.array(PageIdSchema).min(1).max(200),
  nodes: z.record(NodeIdSchema, NodeSchema),
  assets: z.record(AssetIdSchema, AssetSchema),
  components: z.record(ComponentIdSchema, ComponentSchema).optional(),
  componentSets: z.record(ComponentSetIdSchema, ComponentSetSchema).optional(),
  modeGroups: z.record(ModeGroupIdSchema, ModeGroupSchema).optional(),
  variables: z.record(VariableIdSchema, VariableSchema).optional(),
  compositions: z.record(CompositionIdSchema, CompositionSchema).optional(),
  scenes: z.record(SceneIdSchema, SceneSchema).optional(),
  flows: z.record(FlowIdSchema, FlowSchema).optional(),
  data: DataTableSchema.optional(),
  languages: LanguagesSchema.optional(),
});

export type RuneDocument = z.infer<typeof DocumentSchema>;
