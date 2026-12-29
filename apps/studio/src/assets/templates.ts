/** Designs of one's own to begin from: a whole project, a page or one part of a page. */
import {
  commit,
  createDocument,
  createId,
  loadDocument,
  type NodeSpec,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { z } from "zod";
import { type Clipboard, parseClipboard, paste, serialize } from "../editor/clipboard.ts";
import { run } from "../editor/commands.ts";
import { freeName, freeSlug } from "../editor/pages/page-commands.ts";
import { getPlatform } from "../platform/index.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { removeOps, unusedAssets } from "./used.ts";

export const TEMPLATES = "templates";
export type Scope = "project" | "page" | "part";
export const SCOPE_NAMES: Record<Scope, string> = {
  project: "Project",
  page: "Page",
  part: "Part",
};

const RecordSchema = z.strictObject({
  v: z.literal(1),
  name: z.string().min(1).max(120),
  category: z.string().max(60),
  scope: z.enum(["project", "page", "part"]),
  /** The type of work it was made in. */
  workspace: z.string().max(60),
  createdAt: z.string().max(40),
  /** What is shown, and for a project what is begun with. */
  doc: z.unknown(),
  /** For a page or a part: what is put in, as the clipboard holds it. */
  clip: z
    .string()
    .max(5 * 1024 * 1024)
    .optional(),
});

export interface Template {
  id: string;
  name: string;
  category: string;
  scope: Scope;
  workspace: string;
  createdAt: string;
  doc: RuneDocument;
  clip: Clipboard | null;
}

export function readTemplate(id: string, value: unknown): Template | null {
  const parsed = RecordSchema.safeParse(value);
  if (!parsed.success) return null;
  const loaded = loadDocument(parsed.data.doc);
  if (!loaded.ok) return null;
  const { v: _, doc: __, clip: text, ...about } = parsed.data;
  const clip = parseClipboard(text);
  if (about.scope !== "project" && !clip) return null;
  return { ...about, id, doc: loaded.doc, clip };
}

/** Newest first. One that a newer Rune wrote is left out, and left alone. */
export async function templates(): Promise<Template[]> {
  const all = await getPlatform().records.list(TEMPLATES);
  return all
    .flatMap(({ key, value }) => readTemplate(key, value) ?? [])
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Without what nothing in it uses, and without what belongs to the one project it came from. */
function lean(doc: RuneDocument): RuneDocument {
  const result = commit(doc, removeOps(doc, unusedAssets(doc)), { actor: "user" });
  return result.ok ? result.doc : doc;
}

/** A page of its own that shows only this, in the identity of the design. */
function shown(
  from: RuneDocument,
  clip: Clipboard,
  options: {
    name: string;
    artboard?: { width: number; height: number } | undefined;
    part: boolean;
  },
): RuneDocument {
  const doc = createDocument({ name: options.name, dna: from.dna, kind: from.meta.kind });
  const page = doc.pages[doc.pageOrder[0] ?? ""];
  if (!page) return doc;
  const specs = clip.items.map((item): NodeSpec => {
    const spec = structuredClone(item.expanded ?? item.spec);
    if (!options.part) return spec;
    // A part that lay somewhere on its page begins at the corner of its own.
    const base = { ...spec.style?.base } as Record<string, unknown>;
    for (const side of ["left", "top", "right", "bottom", "pin", "position"]) delete base[side];
    return { ...spec, style: { ...spec.style, base } as NodeSpec["style"] };
  });
  const free = options.part && specs.some((s) => s.type !== "section");
  const ops: Operation[] = [
    ...clip.assets.map((asset) => ({ type: "asset.add", params: { asset } })),
    ...(options.artboard
      ? [{ type: "page.update", params: { pageId: page.id, artboard: options.artboard } }]
      : []),
    ...(free
      ? [
          {
            type: "node.insert",
            params: { parentId: page.rootId, node: { type: "section", children: specs } },
          },
        ]
      : specs.map((node) => ({ type: "node.insert", params: { parentId: page.rootId, node } }))),
  ];
  const result = commit(doc, ops, { actor: "user", ids: createId });
  return result.ok ? result.doc : doc;
}

export interface Draft {
  scope: Scope;
  name: string;
  category: string;
  /** Size of the part on the page, for its preview. */
  size?: { width: number; height: number } | undefined;
}

/** What would be stored. Throws with a sentence for people when there is nothing to store. */
export function draftOf(store: EditorStore, { scope, name, category, size }: Draft) {
  const { doc, activePageId, selected } = store.getState();
  const base = {
    v: 1 as const,
    name: name.trim().slice(0, 120),
    category: category.trim().slice(0, 60),
    scope,
    workspace: doc.meta.workspace ?? "",
    createdAt: new Date().toISOString(),
  };
  if (scope === "project") {
    const { seo: _, ...meta } = doc.meta;
    return { ...base, doc: lean({ ...doc, meta: { ...meta, name: base.name } }) };
  }
  const page = doc.pages[activePageId];
  const ids = scope === "page" ? (doc.nodes[page?.rootId ?? ""]?.children ?? []) : selected;
  if (!page || ids.length === 0) throw new Error("There is nothing to save yet.");
  const clip = serialize(doc, ids);
  const artboard =
    scope === "page"
      ? page.artboard && { width: page.artboard.width, height: page.artboard.height }
      : size && { width: Math.ceil(size.width), height: Math.ceil(size.height) };
  return {
    ...base,
    doc: shown(doc, clip, { name: base.name, artboard, part: scope === "part" }),
    clip: JSON.stringify(clip),
  };
}

export async function saveTemplate(
  record: ReturnType<typeof draftOf>,
  id?: string,
): Promise<string> {
  const key = id ?? crypto.randomUUID();
  if (JSON.stringify(record).length > 20 * 1024 * 1024) {
    throw new Error("The design is too large for a template.");
  }
  await getPlatform().records.put(TEMPLATES, key, record);
  return key;
}

export async function renameTemplate(id: string, name: string, category: string): Promise<void> {
  const { records } = getPlatform();
  const old = RecordSchema.safeParse(await records.get(TEMPLATES, id));
  if (!old.success) throw new Error("The template cannot be read.");
  await records.put(TEMPLATES, id, {
    ...old.data,
    name: name.trim().slice(0, 120) || old.data.name,
    category: category.trim().slice(0, 60),
  });
}
export const removeTemplate = (id: string): Promise<void> =>
  getPlatform().records.remove(TEMPLATES, id);

/** A page of the template, or its part where something is picked. */
export function insertTemplate(
  store: EditorStore,
  template: Template,
): { ok: boolean; message?: string } {
  const { clip } = template;
  if (!clip) return { ok: false, message: "A whole project cannot be put into another." };
  if (template.scope === "part") {
    return paste(store, clip)
      ? { ok: true }
      : { ok: false, message: "There is no room for it here." };
  }
  const { doc, activePageId } = store.getState();
  const from = template.doc.pages[template.doc.pageOrder[0] ?? ""];
  const pageId = createId("p");
  const name = freeName(doc, template.name);
  const { artboard } = from ?? {};
  const added = run(
    store,
    [
      {
        type: "page.add",
        params: {
          pageId,
          rootId: createId("n"),
          name,
          slug: freeSlug(doc, name),
          ...(artboard && { artboard }),
        },
      },
    ],
    `Add ${name}`,
  );
  if (!added) return { ok: false, message: "The page could not be added." };
  store.getState().setActivePage(pageId);
  store.getState().select(null);
  if (paste(store, clip)) return { ok: true };
  run(store, [{ type: "page.remove", params: { pageId } }], "Remove page");
  store.getState().setActivePage(activePageId);
  return { ok: false, message: "The page could not be filled." };
}
