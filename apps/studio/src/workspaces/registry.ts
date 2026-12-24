/**
 * The kinds of work Rune is set up for. A workspace chooses tools, panels, sizes and the opening
 * view; the document underneath is the same, so a project can move from one to another.
 */
import type { RuneDocument } from "@rune/document";
import type { ProjectKind } from "@rune/patterns/catalog";

export type WorkspaceGroup = "screen" | "brand" | "media" | "print";

export const GROUPS: { id: WorkspaceGroup; label: string }[] = [
  { id: "screen", label: "Web and apps" },
  { id: "brand", label: "Brand and marketing" },
  { id: "media", label: "Picture, film and motion" },
  { id: "print", label: "Print and documents" },
];

/** Where a new project of this kind opens. */
export type OpeningView = "canvas" | "photo" | "vector" | "composition" | "scene";

export interface WorkspaceInfo {
  id: string;
  label: string;
  /** One short line for the chooser. */
  about: string;
  group: WorkspaceGroup;
  kind: ProjectKind;
  opens: OpeningView;
}

export const WORKSPACES = [
  {
    id: "website",
    label: "Website",
    about: "Responsive pages",
    group: "screen",
    kind: "website",
    opens: "canvas",
  },
  {
    id: "app",
    label: "App and UI",
    about: "Screens and prototypes",
    group: "screen",
    kind: "ui",
    opens: "canvas",
  },
  {
    id: "email",
    label: "Email",
    about: "Newsletters and mailings",
    group: "screen",
    kind: "graphic",
    opens: "canvas",
  },
  {
    id: "logo",
    label: "Logo and brand",
    about: "Marks, colours, brand sheets",
    group: "brand",
    kind: "graphic",
    opens: "vector",
  },
  {
    id: "social",
    label: "Social media",
    about: "Posts, stories, covers",
    group: "brand",
    kind: "graphic",
    opens: "canvas",
  },
  {
    id: "ads",
    label: "Ads and banners",
    about: "Campaign sizes",
    group: "brand",
    kind: "graphic",
    opens: "canvas",
  },
  {
    id: "photo",
    label: "Photo editing",
    about: "Retouch, grade, cut out",
    group: "media",
    kind: "graphic",
    opens: "photo",
  },
  {
    id: "illustration",
    label: "Illustration",
    about: "Drawing and vector art",
    group: "media",
    kind: "graphic",
    opens: "vector",
  },
  {
    id: "video",
    label: "Video",
    about: "Cut, grade, titles, sound",
    group: "media",
    kind: "graphic",
    opens: "composition",
  },
  {
    id: "motion",
    label: "Motion graphics",
    about: "Animated titles and effects",
    group: "media",
    kind: "graphic",
    opens: "composition",
  },
  {
    id: "three-d",
    label: "3D",
    about: "Solid type, products, scenes",
    group: "media",
    kind: "graphic",
    opens: "scene",
  },
  {
    id: "pattern",
    label: "Pattern and texture",
    about: "Backgrounds and repeats",
    group: "media",
    kind: "graphic",
    opens: "canvas",
  },
  {
    id: "presentation",
    label: "Presentation",
    about: "Slides and pitch decks",
    group: "print",
    kind: "graphic",
    opens: "canvas",
  },
  {
    id: "print",
    label: "Print",
    about: "Posters, flyers, cards",
    group: "print",
    kind: "graphic",
    opens: "canvas",
  },
  {
    id: "document",
    label: "Document",
    about: "Reports, menus, invoices",
    group: "print",
    kind: "graphic",
    opens: "canvas",
  },
  {
    id: "packaging",
    label: "Packaging",
    about: "Labels, boxes, wraps",
    group: "print",
    kind: "graphic",
    opens: "canvas",
  },
] as const satisfies readonly WorkspaceInfo[];

export type WorkspaceId = (typeof WORKSPACES)[number]["id"];
const BY_KIND: Record<ProjectKind, WorkspaceId> = {
  website: "website",
  ui: "app",
  graphic: "print",
};

export const workspaceInfo = (id: string): WorkspaceInfo | undefined =>
  WORKSPACES.find((w) => w.id === id);

/** Older projects have no workspace, and a newer Rune may know more of them. */
export const workspaceOf = (doc: Pick<RuneDocument, "meta">): WorkspaceInfo =>
  workspaceInfo(doc.meta.workspace ?? "") ?? workspaceInfo(BY_KIND[doc.meta.kind])!;
