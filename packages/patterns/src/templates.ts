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
import { createAssetSink } from "./patterns/assets.ts";
import { SITE_META, type SiteMeta, type TemplatePage } from "./site-data.ts";
import { buildDNA, type LookOptions, resolveTheme } from "./theme.ts";
import type { Link, SectionContent } from "./types.ts";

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

/** A section's words for one page, with links that lead to the pages actually created. */
function contentFor(
  meta: SiteMeta,
  page: TemplatePage,
  patternId: string,
  pages: readonly TemplatePage[],
): SectionContent {
  const own = { ...meta.content?.[patternId], ...page.content?.[patternId] };
  const links = pages.map((p) => [p.name, `/${p.slug}`] as const);
  /** "@slug" in content means a page of this site; a page left out falls back to the last one. */
  const href = (to: string) => {
    if (!to.startsWith("@")) return to;
    const hit = pages.find((p) => (p.slug || "home") === to.slice(1)) ?? pages.at(-1);
    return `/${hit?.slug ?? ""}`;
  };
  const fix = (link: Link): Link => [link[0], href(link[1])];
  const last = links.at(-1)?.[1] ?? "/";
  /** A sample address under a domain reserved for examples. */
  const mail = `hello@${meta.brand.toLowerCase().replace(/[^a-z]+/g, "")}.example`;
  return {
    brand: meta.brand,
    links,
    ...(patternId === "contact-block" && {
      items: [
        ["Email", mail, `mailto:${mail}`],
        ["Phone", "+49 30 23125 100", "tel:+493023125100"],
        ["Visit", "By appointment", `mailto:${mail}?subject=Visit`],
      ],
    }),
    ...own,
    primary: own.primary ? fix(own.primary) : [meta.action, last],
    secondary: own.secondary ? fix(own.secondary) : ["Learn more", links[1]?.[1] ?? "/"],
    ...(own.links && { links: own.links.map(fix) }),
  };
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
  const assets = createAssetSink(base.dna, ids);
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
      const content = contentFor(meta, tp, patternId, pages);
      ops.push({
        type: "node.insert",
        params: { parentId: rootId, node: pattern.build({ dna: base.dna, content, assets }) },
      });
    }
  });
  // Drawings must exist before the sections that show them.
  ops.unshift(...assets.operations());

  const result = commit(base, ops, { actor: "user", ids });
  if (!result.ok) {
    throw new Error(`Template "${meta.id}" failed: ${result.error.code} ${result.error.message}`);
  }
  return result.doc;
}
