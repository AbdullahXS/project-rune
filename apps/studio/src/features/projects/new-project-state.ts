/** The choices behind the New project dialog, and what follows from them. */
import {
  type CatalogEntry,
  catalogFor,
  entriesIn,
  entrySizes,
  getEntry,
  LOOKS,
  type ProjectKind,
} from "@rune/patterns/catalog";
import {
  DEVICES,
  getDevice,
  getSize,
  type Orientation,
  orient,
  type Size,
  type SizePreset,
  toPx,
  type Unit,
} from "@rune/patterns/sizes";
import { type WorkspaceId, workspaceInfo } from "../../workspaces/registry.ts";
import { setupOf } from "../../workspaces/setup.ts";
import { BLANK } from "./project-builder.ts";

export interface SetupState {
  workspace: WorkspaceId;
  /** Follows from the workspace. */
  kind: ProjectKind;
  templateId: string;
  /** Null until the person types a name of their own. */
  name: string | null;
  /** "" keeps the template's colours; `kit:<id>` is a saved brand kit. */
  palette: string;
  /** "" keeps the template's fonts. */
  pairingId: string;
  mode: "light" | "dark" | null;
  deviceId: string | null;
  sizeId: string | null;
  custom: { width: string; height: string; unit: Unit };
  orientation: Orientation | null;
  /** Frame keys left out. */
  excluded: readonly string[];
  /** Films only. Null: the workspace's own. */
  fps: number | null;
  seconds: string | null;
}

export const initialState: SetupState = {
  workspace: "website",
  kind: "website",
  templateId: BLANK,
  name: null,
  palette: "",
  pairingId: "",
  mode: null,
  deviceId: null,
  sizeId: null,
  custom: { width: "1200", height: "800", unit: "px" },
  orientation: null,
  excluded: [],
  fps: null,
  seconds: null,
};

/** The first choices of one kind of work. */
export const startIn = (workspace: WorkspaceId): SetupState => ({
  ...initialState,
  workspace,
  kind: workspaceInfo(workspace)?.kind ?? "graphic",
});

export const CUSTOM = "custom";

/** Another type or template starts from its own size and screens; colour and font choices stay. */
export const choose = (
  state: SetupState,
  change: { workspace: WorkspaceId } | { templateId: string },
): SetupState => ({
  ...state,
  ...("workspace" in change
    ? {
        workspace: change.workspace,
        kind: workspaceInfo(change.workspace)?.kind ?? "graphic",
        templateId: BLANK,
        fps: null,
        seconds: null,
      }
    : change),
  deviceId: null,
  sizeId: null,
  orientation: null,
  excluded: [],
});

export const entryOf = (s: SetupState): CatalogEntry | undefined =>
  s.templateId === BLANK ? undefined : getEntry(s.templateId);

export function defaultName(s: SetupState): string {
  const entry = entryOf(s);
  return entry?.name ?? setupOf(s.workspace).untitled;
}

export const nameOf = (s: SetupState) => s.name ?? defaultName(s);

export function devicesFor(entry: CatalogEntry | undefined) {
  if (!entry) return DEVICES;
  return DEVICES.filter((d) =>
    entry.layout === "phone"
      ? d.family === "phone"
      : d.family === "computer" || d.id === "tablet-wide",
  );
}

export function deviceOf(s: SetupState) {
  const entry = entryOf(s);
  const fallback = entry?.layout === "computer" ? "laptop" : "iphone";
  return getDevice(s.deviceId ?? fallback) ?? DEVICES[0]!;
}

export function sizeIdOf(s: SetupState): string {
  const entry = entryOf(s);
  return s.sizeId ?? entry?.sizes?.[0] ?? setupOf(s.workspace).sizes[0] ?? "social";
}

export const templateSizes = (entry: CatalogEntry): SizePreset[] => entrySizes(entry);

/** The size the project will be made at, or null while the custom size is not usable. */
export function sizeOf(s: SetupState): Size | null {
  if (s.kind === "website") return null;
  if (s.kind === "ui") {
    const d = deviceOf(s);
    return { width: d.width, height: d.height };
  }
  const id = sizeIdOf(s);
  let size: Size;
  if (id === CUSTOM) {
    const width = toPx(Number(s.custom.width), s.custom.unit);
    const height = toPx(Number(s.custom.height), s.custom.unit);
    if (Number.isNaN(width) || Number.isNaN(height)) return null;
    size = { width, height };
  } else {
    const entry = entryOf(s);
    const own = entry && templateSizes(entry).find((p) => p.id === id);
    size = own ?? getSize(id) ?? getSize("social")!;
  }
  if (s.orientation && !entryOf(s)) size = orient(size, s.orientation);
  return { width: size.width, height: size.height };
}

/** Rate and length of a film, or null while the length is not usable. */
export function filmOf(s: SetupState): { fps: number; seconds: number } | null {
  const film = setupOf(s.workspace).film;
  if (!film) return null;
  const seconds = s.seconds === null ? film.seconds : Number(s.seconds);
  if (!(seconds >= 1 && seconds <= 3600)) return null;
  return { fps: s.fps ?? film.fps, seconds };
}

export const includeOf = (s: SetupState): string[] | undefined => {
  const entry = entryOf(s);
  if (!entry || s.excluded.length === 0) return undefined;
  return entry.frames.map((f) => f.key).filter((k) => !s.excluded.includes(k));
};

/** Leaves a frame in or out. The last one cannot be removed. */
export function toggleFrame(s: SetupState, key: string): SetupState {
  const entry = entryOf(s);
  if (!entry) return s;
  const excluded = s.excluded.includes(key)
    ? s.excluded.filter((k) => k !== key)
    : [...s.excluded, key];
  return excluded.length >= entry.frames.length ? s : { ...s, excluded };
}

export const lookOf = (entry: CatalogEntry | undefined) => entry?.look ?? LOOKS.neutral;

/** Templates of a workspace: by category for graphics, everything of the kind for the others. */
export function entriesFor(workspace: WorkspaceId): CatalogEntry[] {
  const { categories } = setupOf(workspace);
  return categories.length
    ? entriesIn(categories)
    : catalogFor(workspaceInfo(workspace)?.kind ?? "website");
}
export const categoriesOf = (workspace: WorkspaceId): string[] => [
  ...new Set([...setupOf(workspace).categories, ...entriesFor(workspace).map((e) => e.category)]),
];

export function visibleEntries(
  workspace: WorkspaceId,
  category: string,
  query: string,
): CatalogEntry[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return entriesFor(workspace).filter((e) => {
    if (category && e.category !== category) return false;
    const text = `${e.name} ${e.category} ${e.description} ${e.keywords}`.toLocaleLowerCase();
    return words.every((w) => text.includes(w));
  });
}
