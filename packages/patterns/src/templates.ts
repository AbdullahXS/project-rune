import {
  commit,
  createDocument,
  createId,
  type IdFactory,
  type Operation,
  type RuneDocument,
  type VisualDNA,
} from "@rune/document";
import { getPattern } from "./index.ts";
import { SITE_META, type TemplatePage } from "./site-data.ts";
import { buildDNA, type LookOptions, resolveTheme } from "./theme.ts";

export type { TemplatePage } from "./site-data.ts";

export interface SiteTemplate {
  id: string;
  name: string;
  description: string;
  kind: "website";
  pages: readonly TemplatePage[];
}

/** Whole-site starting points. Each one only composes patterns from the library. */
export const TEMPLATES: readonly SiteTemplate[] = Object.freeze(
  SITE_META.map(({ id, name, description, pages }) => ({
    id,
    name,
    description,
    kind: "website" as const,
    pages,
  })),
);

export function getTemplate(id: string): SiteTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id);
}

export interface CreateFromTemplateOptions extends LookOptions {
  name: string;
  now?: string | undefined;
  ids?: IdFactory | undefined;
  /** Use this identity instead of the template's own. */
  dna?: VisualDNA | undefined;
  /** Keys of the pages to create ("home" for the first). Empty or absent means all. */
  include?: readonly string[] | undefined;
}

/**
 * Builds a normal Rune document from a template. Pages and sections are created with real
 * operations in one transaction, so the result is valid and every later edit is undoable.
 */
export function createFromTemplate(
  templateId: string,
  options: CreateFromTemplateOptions,
): RuneDocument {
  const meta = SITE_META.find((t) => t.id === templateId);
  if (!meta) throw new Error(`Unknown template "${templateId}"`);
  const ids = options.ids ?? createId;
  const base = createDocument({
    name: options.name,
    kind: "website",
    ids,
    ...(options.now !== undefined && { now: options.now }),
    dna: options.dna ?? buildDNA(resolveTheme(meta.look, options)),
  });

  const wanted = meta.pages.filter((p) => options.include?.includes(p.slug || "home"));
  const pages = (wanted.length ? wanted : meta.pages).map((p, i) =>
    i === 0 ? { ...p, slug: "" } : p,
  );

  const ops: Operation[] = [];
  pages.forEach((tp, i) => {
    let pageId = base.pageOrder[0] as string;
    let rootId = base.pages[pageId]?.rootId as string;
    if (i === 0) {
      ops.push({ type: "page.update", params: { pageId, name: tp.name, slug: tp.slug } });
    } else {
      pageId = ids("p");
      rootId = ids("n");
      ops.push({
        type: "page.add",
        params: { pageId, rootId, name: tp.name, slug: tp.slug },
      });
    }
    for (const patternId of tp.sections) {
      const pattern = getPattern(patternId);
      if (!pattern) throw new Error(`Template "${meta.id}" uses unknown pattern "${patternId}"`);
      ops.push({
        type: "node.insert",
        params: { parentId: rootId, node: pattern.build({ dna: base.dna }) },
      });
    }
  });

  const result = commit(base, ops, { actor: "user", ids });
  if (!result.ok) {
    throw new Error(`Template "${meta.id}" failed: ${result.error.code} ${result.error.message}`);
  }
  return result.doc;
}
