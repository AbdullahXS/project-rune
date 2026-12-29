import { z } from "zod";
import { vectorAssetIssues } from "../integrity.ts";
import { isScreen } from "../interactions.ts";
import { AssetSchema } from "../schema/assets.ts";
import { TOKEN_VALUE_SCHEMAS } from "../schema/dna.ts";
import {
  ArtboardSchema,
  DocumentMetaSchema,
  GuidesSchema,
  LayoutGridSchema,
  PagePositionSchema,
  PageSchema,
  PrototypeSchema,
  SeoSchema,
  SlugSchema,
} from "../schema/document.ts";
import type { RuneNode } from "../schema/nodes.ts";
import {
  AssetCreditSchema,
  assetRecordShape,
  LibraryOriginSchema,
  MAX_TAGS,
  TagSchema,
} from "../schema/origin.ts";
import {
  AssetIdSchema,
  NodeIdSchema,
  PageIdSchema,
  type TokenGroup,
  TokenKeySchema,
  TokenPathSchema,
  type TokenRef,
} from "../schema/primitives.ts";
import { STYLE_TARGETS } from "../schema/style.ts";
import { forEachTokenRef, parseTokenPath, resolveToken } from "../tokens.ts";
import { assetUses, visitAssets } from "../uses.ts";
import { cloneSubtree } from "./clone.ts";
import {
  ALL_ACTORS,
  asDoc,
  assertEditable,
  type DocDraft,
  defineOp,
  OpError,
  plainCopy,
  subtreeIds,
} from "./core.ts";
import { copyLinks, releasePage } from "./editorial-ops.ts";
import { dropOverlay } from "./interaction-ops.ts";
import { copyTreeWords } from "./language-ops.ts";
import { carryModeValues } from "./mode-ops.ts";

// ── tokens ────────────────────────────────────────────────────────────────────

const upsertVariant = <G extends TokenGroup>(group: G) =>
  z.strictObject({
    group: z.literal(group),
    key: TokenKeySchema,
    value: TOKEN_VALUE_SCHEMAS[group],
  });

export const tokenUpsert = defineOp({
  type: "token.upsert",
  summary:
    "Create or replace a Visual DNA token (color, space, radius, shadow, font, text, duration, easing). Linked elements update automatically.",
  params: z.discriminatedUnion("group", [
    upsertVariant("color"),
    upsertVariant("space"),
    upsertVariant("radius"),
    upsertVariant("shadow"),
    upsertVariant("font"),
    upsertVariant("text"),
    upsertVariant("duration"),
    upsertVariant("easing"),
  ]),
  actors: ALL_ACTORS,
  apply(draft, p) {
    if (p.group === "text" && !Object.hasOwn(draft.dna.font, p.value.font)) {
      throw new OpError("INVALID_TARGET", `Font token "${p.value.font}" does not exist`);
    }
    if (p.group === "font") {
      const { source, assetId } = p.value;
      if (source === "asset" && !assetId) {
        throw new OpError("INVALID_TARGET", "This font needs its file");
      }
      if (assetId && !Object.hasOwn(draft.assets, assetId)) {
        throw new OpError("NOT_FOUND", `Asset ${assetId} does not exist`);
      }
    }
    const group = draft.dna[p.group] as Record<string, unknown>;
    group[p.key] = structuredClone(p.value);
  },
});

function collectRefs(draft: DocDraft, path: string): { ref: TokenRef; nodeId?: string }[] {
  const refs: { ref: TokenRef; nodeId?: string }[] = [];
  forEachTokenRef(asDoc(draft), (ref, where) => {
    if (ref.token === path)
      refs.push({ ref, ...(where.kind === "node" && { nodeId: where.nodeId }) });
  });
  return refs;
}

export const tokenDelete = defineOp({
  type: "token.delete",
  summary:
    "Delete a token. Fails if anything uses it, unless reassignTo names another token of the same group to use instead.",
  params: z.strictObject({ path: TokenPathSchema, reassignTo: TokenPathSchema.optional() }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const target = parseTokenPath(p.path);
    if (!target || resolveToken(asDoc(draft).dna, p.path) === undefined) {
      throw new OpError("NOT_FOUND", `Token "${p.path}" does not exist`);
    }
    if (p.reassignTo !== undefined) {
      const replacement = parseTokenPath(p.reassignTo);
      if (!replacement || replacement.group !== target.group || p.reassignTo === p.path) {
        throw new OpError(
          "INVALID_TARGET",
          "reassignTo must be a different token of the same group",
        );
      }
      if (resolveToken(asDoc(draft).dna, p.reassignTo) === undefined) {
        throw new OpError("NOT_FOUND", `Token "${p.reassignTo}" does not exist`);
      }
    }
    const refs = collectRefs(draft, p.path);
    const fontUsers =
      target.group === "font"
        ? Object.values(draft.dna.text).filter((t) => t.font === target.key)
        : [];
    const uses = refs.length + fontUsers.length;
    if (uses > 0 && p.reassignTo === undefined) {
      throw new OpError("IN_USE", `Token "${p.path}" is used ${uses} time(s)`);
    }
    if (p.reassignTo !== undefined) {
      // Reassigning rewrites node data, so the AI may not do it to locked nodes.
      for (const { nodeId } of refs) if (nodeId !== undefined) assertEditable(draft, nodeId, ctx);
      for (const { ref } of refs) ref.token = p.reassignTo;
      const newKey = (parseTokenPath(p.reassignTo) as { key: string }).key;
      for (const text of fontUsers) text.font = newKey;
    }
    carryModeValues(draft, target, p.reassignTo ? parseTokenPath(p.reassignTo) : null);
    delete (draft.dna[target.group] as Record<string, unknown>)[target.key];
  },
});

export const dnaUpdate = defineOp({
  type: "dna.update",
  summary:
    "Update non-token Visual DNA settings: motion intensity, illustration style, icons, layout.",
  params: z.strictObject({
    motion: z.strictObject({ intensity: z.enum(["none", "subtle", "expressive"]) }).optional(),
    illustration: z
      .strictObject({
        style: z.string().max(500).optional(),
        strokeWidth: z.number().min(0).max(32).optional(),
        cornerStyle: z.enum(["sharp", "rounded"]).optional(),
        palette: z
          .array(z.strictObject({ token: z.string().regex(/^color\./) }))
          .max(12)
          .optional(),
      })
      .optional(),
    icons: z
      .strictObject({
        style: z.enum(["outline", "solid", "duotone"]).optional(),
        strokeWidth: z.number().min(0).max(8).optional(),
      })
      .optional(),
    layout: z
      .strictObject({
        maxWidth: z.number().int().min(320).max(4000).optional(),
        gutter: z.number().int().min(0).max(200).optional(),
        sectionPadding: z
          .strictObject({
            desktop: z.number().int().min(0).max(400),
            tablet: z.number().int().min(0).max(400),
            mobile: z.number().int().min(0).max(400),
          })
          .optional(),
      })
      .optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const dna = draft.dna;
    if (p.motion) dna.motion = { ...p.motion };
    if (p.illustration) {
      for (const ref of p.illustration.palette ?? []) {
        if (resolveToken(asDoc(draft).dna, ref.token) === undefined) {
          throw new OpError("NOT_FOUND", `Token "${ref.token}" does not exist`);
        }
      }
      Object.assign(dna.illustration, structuredClone(p.illustration));
    }
    if (p.icons) Object.assign(dna.icons, p.icons);
    if (p.layout) Object.assign(dna.layout, structuredClone(p.layout));
  },
});

// ── pages ─────────────────────────────────────────────────────────────────────

function assertUniqueSlug(draft: DocDraft, slug: string, exceptPageId?: string) {
  for (const page of Object.values(draft.pages)) {
    if (page.slug === slug && page.id !== exceptPageId) {
      throw new OpError("CONFLICT", `Slug "${slug}" is already used by page ${page.name}`);
    }
  }
}

export const pageAdd = defineOp({
  type: "page.add",
  summary: "Add a page with an empty root.",
  params: z.strictObject({
    pageId: PageIdSchema.optional(),
    rootId: NodeIdSchema.optional(),
    name: z.string().min(1).max(120),
    slug: SlugSchema,
    index: z.number().int().min(0).optional(),
    artboard: ArtboardSchema.optional(),
    position: PagePositionSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const pageId = p.pageId ?? ctx.ids("p");
    const rootId = p.rootId ?? ctx.ids("n");
    if (Object.hasOwn(draft.pages, pageId)) throw new OpError("CONFLICT", `Page ${pageId} exists`);
    if (Object.hasOwn(draft.nodes, rootId)) throw new OpError("CONFLICT", `Node ${rootId} exists`);
    if (draft.pageOrder.length >= 200) throw new OpError("LIMIT", "A project can have 200 pages");
    assertUniqueSlug(draft, p.slug);
    const index = p.index ?? draft.pageOrder.length;
    if (index > draft.pageOrder.length) throw new OpError("INVALID_TARGET", "Index out of range");
    const root: RuneNode = {
      id: rootId,
      type: "root",
      parentId: null,
      children: [],
      props: {},
      style: { base: {} },
    };
    draft.nodes[rootId] = root;
    draft.pages[pageId] = { id: pageId, name: p.name, slug: p.slug, rootId };
    if (p.artboard) draft.pages[pageId].artboard = { ...p.artboard };
    if (p.position) draft.pages[pageId].position = { ...p.position };
    draft.pageOrder.splice(index, 0, pageId);
  },
});

const getPage = (draft: DocDraft, id: string) => {
  const page = Object.hasOwn(draft.pages, id) ? draft.pages[id] : undefined;
  if (!page) throw new OpError("NOT_FOUND", `Page ${id} does not exist`);
  return page;
};

export const pageUpdate = defineOp({
  type: "page.update",
  summary:
    "Rename a page, change its slug, or set its SEO metadata, artboard size, canvas position, guides, layout grid or speaker notes (null clears).",
  params: z.strictObject({
    pageId: PageIdSchema,
    name: z.string().min(1).max(120).optional(),
    slug: SlugSchema.optional(),
    seo: SeoSchema.nullable().optional(),
    artboard: ArtboardSchema.nullable().optional(),
    guides: GuidesSchema.nullable().optional(),
    grid: LayoutGridSchema.nullable().optional(),
    position: PagePositionSchema.nullable().optional(),
    notes: PageSchema.shape.notes.nullable(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const page = getPage(draft, p.pageId);
    if (p.slug !== undefined) {
      assertUniqueSlug(draft, p.slug, page.id);
      page.slug = p.slug;
    }
    if (p.name !== undefined) page.name = p.name;
    if (p.artboard === null) delete page.artboard;
    else if (p.artboard !== undefined) page.artboard = { ...p.artboard };
    if (p.position === null) delete page.position;
    else if (p.position !== undefined) page.position = { ...p.position };
    if (p.guides === null) delete page.guides;
    else if (p.guides !== undefined) page.guides = structuredClone(p.guides);
    if (p.notes === null || p.notes === "") delete page.notes;
    else if (p.notes !== undefined) page.notes = p.notes;
    if (p.grid === null) delete page.grid;
    else if (p.grid !== undefined) page.grid = { ...p.grid };
    if (p.seo === null) delete page.seo;
    else if (p.seo !== undefined) {
      if (p.seo.ogImage) assertImageAsset(draft, p.seo.ogImage);
      page.seo = { ...p.seo };
    }
  },
});

export const pageDuplicate = defineOp({
  type: "page.duplicate",
  summary: "Copy a page with all of its content and place it after the original.",
  params: z.strictObject({
    pageId: PageIdSchema,
    newPageId: PageIdSchema.optional(),
    name: z.string().min(1).max(120),
    slug: SlugSchema,
    position: PagePositionSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const page = getPage(draft, p.pageId);
    const newId = p.newPageId ?? ctx.ids("p");
    if (Object.hasOwn(draft.pages, newId)) throw new OpError("CONFLICT", `Page ${newId} exists`);
    if (draft.pageOrder.length >= 200) throw new OpError("LIMIT", "A project can have 200 pages");
    assertUniqueSlug(draft, p.slug);
    const rootId = cloneSubtree(draft, page.rootId, null, ctx, { keepAnchors: true });
    const copy = plainCopy(page);
    // Two frames in the same place would hide one another; without a position the canvas picks one.
    delete copy.position;
    delete copy.numbering;
    // A copy stands on its own.
    delete copy.size;
    if (p.position) copy.position = { ...p.position };
    draft.pages[newId] = { ...copy, id: newId, name: p.name, slug: p.slug, rootId };
    draft.pageOrder.splice(draft.pageOrder.indexOf(page.id) + 1, 0, newId);
    copyLinks(draft, page.rootId, rootId, ctx);
    copyTreeWords(draft, page.rootId, rootId);
  },
});

export const pageDelete = defineOp({
  type: "page.delete",
  summary: "Delete a page and all of its content. The last page cannot be deleted.",
  params: z.strictObject({ pageId: PageIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const page = getPage(draft, p.pageId);
    if (draft.pageOrder.length <= 1)
      throw new OpError("INVALID_TARGET", "Cannot delete the last page");
    assertEditable(draft, page.rootId, ctx, "subtree");
    releasePage(draft, page.id, ctx);
    for (const id of subtreeIds(draft, page.rootId)) delete draft.nodes[id];
    draft.pageOrder.splice(draft.pageOrder.indexOf(page.id), 1);
    delete draft.pages[page.id];
    dropOverlay(draft, page.id);
  },
});

export const pageReorder = defineOp({
  type: "page.reorder",
  summary: "Set the page order. Must list every page exactly once.",
  params: z.strictObject({ pageOrder: z.array(PageIdSchema).min(1).max(200) }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const current = new Set(draft.pageOrder);
    const next = new Set(p.pageOrder);
    if (next.size !== p.pageOrder.length || next.size !== current.size) {
      throw new OpError("INVALID_TARGET", "pageOrder must list every page exactly once");
    }
    for (const id of next) if (!current.has(id)) throw new OpError("NOT_FOUND", `Page ${id}`);
    draft.pageOrder.splice(0, draft.pageOrder.length, ...p.pageOrder);
  },
});

// ── project meta & settings ───────────────────────────────────────────────────

export const metaUpdate = defineOp({
  type: "meta.update",
  summary: "Update the project name, kind, workspace, language or site-wide SEO (null clears SEO).",
  params: z.strictObject({
    name: DocumentMetaSchema.shape.name.optional(),
    kind: DocumentMetaSchema.shape.kind.optional(),
    workspace: DocumentMetaSchema.shape.workspace,
    lang: DocumentMetaSchema.shape.lang.optional(),
    seo: SeoSchema.nullable().optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    if (p.name !== undefined) draft.meta.name = p.name;
    if (p.kind !== undefined) draft.meta.kind = p.kind;
    if (p.workspace !== undefined) draft.meta.workspace = p.workspace;
    if (p.lang !== undefined) {
      if (draft.languages?.list.some((l) => l.lang === p.lang)) {
        throw new OpError("CONFLICT", "The design has words in this language already");
      }
      draft.meta.lang = p.lang;
    }
    if (p.seo === null) delete draft.meta.seo;
    else if (p.seo !== undefined) {
      if (p.seo.ogImage) assertImageAsset(draft, p.seo.ogImage);
      draft.meta.seo = { ...p.seo };
    }
  },
});

export const settingsUpdate = defineOp({
  type: "settings.update",
  summary:
    "Change responsive breakpoints (max-width px; tablet must exceed mobile), or the first screen and the device of the prototype (null clears).",
  params: z.strictObject({
    breakpoints: z
      .strictObject({
        tablet: z.number().int().min(600).max(1600),
        mobile: z.number().int().min(320).max(900),
      })
      .optional(),
    prototype: PrototypeSchema.nullable().optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    if (p.breakpoints) {
      if (p.breakpoints.tablet <= p.breakpoints.mobile) {
        throw new OpError("INVALID_TARGET", "Tablet breakpoint must be larger than mobile");
      }
      draft.settings.breakpoints = { ...p.breakpoints };
    }
    const { startPageId, device } = p.prototype ?? {};
    if (startPageId && !isScreen(asDoc(draft), startPageId)) {
      throw new OpError("INVALID_TARGET", "A prototype begins with an ordinary page");
    }
    if (startPageId || device) draft.settings.prototype = structuredClone(p.prototype ?? {});
    else if (p.prototype !== undefined) delete draft.settings.prototype;
  },
});

export const settingsKeepRules = defineOp({
  type: "settings.keepRules",
  summary:
    "In an organisation: the least role that may change or remove rules on objects; null lets everyone who can edit do it.",
  params: z.strictObject({
    role: z.enum(["creator", "manager", "admin", "owner"]).nullable(),
  }),
  // As with the rules themselves, only a person decides this.
  actors: ["user"],
  apply(draft, p) {
    if (p.role) draft.settings.rulesBy = p.role;
    else delete draft.settings.rulesBy;
  },
});

// ── assets ────────────────────────────────────────────────────────────────────

function assertImageAsset(draft: DocDraft, id: string) {
  const asset = Object.hasOwn(draft.assets, id) ? draft.assets[id] : undefined;
  if (asset?.kind !== "image") {
    throw new OpError("NOT_FOUND", `Image asset ${id} does not exist`);
  }
}

export const assetAdd = defineOp({
  type: "asset.add",
  summary: "Register an image, vector or font asset in the project.",
  params: z.strictObject({ asset: AssetSchema }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    if (Object.hasOwn(draft.assets, p.asset.id)) {
      throw new OpError("CONFLICT", `Asset ${p.asset.id} already exists`);
    }
    const asset = structuredClone(p.asset);
    draft.assets[asset.id] = asset;
    if (asset.kind === "vector") {
      const issue = vectorAssetIssues(asDoc(draft), asset)[0];
      if (issue) throw new OpError("INVALID_RESULT", issue.message, issue.path);
    }
  },
});

export const assetReplace = defineOp({
  type: "asset.replace",
  summary: "Replace an asset's content in place (same id and kind); everything using it updates.",
  params: z.strictObject({ asset: AssetSchema }),
  actors: ["user", "system"],
  apply(draft, p) {
    const old = Object.hasOwn(draft.assets, p.asset.id) ? draft.assets[p.asset.id] : undefined;
    if (!old) throw new OpError("NOT_FOUND", `Asset ${p.asset.id} does not exist`);
    if (old.kind !== p.asset.kind) {
      throw new OpError("INVALID_TARGET", `Asset ${p.asset.id} is ${old.kind}`);
    }
    const asset = structuredClone(p.asset);
    draft.assets[asset.id] = asset;
    if (asset.kind === "vector") {
      const issue = vectorAssetIssues(asDoc(draft), asset)[0];
      if (issue) throw new OpError("INVALID_RESULT", issue.message, issue.path);
    }
  },
});

export const assetSwap = defineOp({
  type: "asset.swap",
  summary:
    "Show another asset of the same kind where one is used now: everywhere, or only in the places named by `uses` (keys from assetUses).",
  params: z.strictObject({
    assetId: AssetIdSchema,
    withId: AssetIdSchema,
    uses: z.array(z.string().max(200)).min(1).max(5000).optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const [old, next] = [p.assetId, p.withId].map((id) => {
      const asset = Object.hasOwn(draft.assets, id) ? draft.assets[id] : undefined;
      if (!asset) throw new OpError("NOT_FOUND", `Asset ${id} does not exist`);
      return asset;
    });
    if (old?.kind !== next?.kind) {
      throw new OpError("INVALID_TARGET", `Asset ${p.withId} is ${next?.kind}`);
    }
    if (old?.kind === "font") {
      // A font token also names the family, so the token itself has to change.
      throw new OpError("INVALID_TARGET", "Change a font through its token");
    }
    const only = p.uses && new Set(p.uses);
    let swapped = 0;
    visitAssets(asDoc(draft), (use, id) => {
      // What an adjusted picture is made from belongs to its adjustments.
      if (id !== p.assetId || use.at === "source" || (only && !only.has(use.key))) return undefined;
      swapped++;
      const layer =
        use.at === "layer" && draft.compositions?.[use.compositionId]?.layers[use.layerId];
      // The shake was measured on the old file.
      if (layer && layer.type === "video") delete layer.props.stabilise;
      return p.withId;
    });
    if (swapped === 0) throw new OpError("NOT_FOUND", `Asset ${p.assetId} is not used there`);
  },
});

export const assetRename = defineOp({
  type: "asset.rename",
  summary: "Rename an asset.",
  params: z.strictObject({ assetId: AssetIdSchema, name: z.string().min(1).max(120) }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const asset = Object.hasOwn(draft.assets, p.assetId) ? draft.assets[p.assetId] : undefined;
    if (!asset) throw new OpError("NOT_FOUND", `Asset ${p.assetId} does not exist`);
    asset.name = p.name;
  },
});

const CREDIT_KEYS = Object.keys(AssetCreditSchema.shape) as [
  keyof typeof AssetCreditSchema.shape,
  ...(keyof typeof AssetCreditSchema.shape)[],
];
const TagList = z.array(TagSchema).max(MAX_TAGS);

export const assetDescribe = defineOp({
  type: "asset.describe",
  summary:
    "Change what is noted about one or several assets: tags to add and remove, details of the licence, the library they came from, the day they were added.",
  params: z.strictObject({
    assetIds: z.array(AssetIdSchema).min(1).max(5000),
    addTags: TagList.optional(),
    removeTags: TagList.optional(),
    /** Only what is given changes. */
    credit: AssetCreditSchema.optional(),
    clearCredit: z.array(z.enum(CREDIT_KEYS)).optional(),
    from: LibraryOriginSchema.nullable().optional(),
    addedAt: assetRecordShape.addedAt,
  }),
  // Who made something and what is allowed is for a person to say.
  actors: ["user", "system"],
  apply(draft, p) {
    for (const id of new Set(p.assetIds)) {
      const asset = Object.hasOwn(draft.assets, id) ? draft.assets[id] : undefined;
      if (!asset) throw new OpError("NOT_FOUND", `Asset ${id} does not exist`);
      if (p.addTags || p.removeTags) {
        const gone = new Set(p.removeTags);
        const tags = [
          ...new Set([...(asset.tags ?? []).filter((t) => !gone.has(t)), ...(p.addTags ?? [])]),
        ];
        if (tags.length > MAX_TAGS) {
          throw new OpError("LIMIT", `"${asset.name}" can have ${MAX_TAGS} tags`);
        }
        if (tags.length > 0) asset.tags = tags;
        else delete asset.tags;
      }
      if (p.credit || p.clearCredit) {
        const credit = { ...plainCopy(asset.credit ?? {}), ...structuredClone(p.credit ?? {}) };
        for (const key of p.clearCredit ?? []) delete credit[key];
        if (Object.keys(credit).length > 0) asset.credit = credit;
        else delete asset.credit;
      }
      if (p.from) asset.from = { ...p.from };
      else if (p.from === null) delete asset.from;
      if (p.addedAt) asset.addedAt = p.addedAt;
    }
  },
});

export const assetRemove = defineOp({
  type: "asset.remove",
  summary: "Remove an asset that nothing uses any more.",
  params: z.strictObject({ assetId: AssetIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    if (!Object.hasOwn(draft.assets, p.assetId)) {
      throw new OpError("NOT_FOUND", `Asset ${p.assetId} does not exist`);
    }
    const uses = assetUses(asDoc(draft), p.assetId).length;
    if (uses > 0) throw new OpError("IN_USE", `Asset ${p.assetId} is used ${uses} time(s)`);
    delete draft.assets[p.assetId];
  },
});

export const DOC_OPS = [
  tokenUpsert,
  tokenDelete,
  dnaUpdate,
  pageAdd,
  pageUpdate,
  pageDuplicate,
  pageDelete,
  pageReorder,
  metaUpdate,
  settingsUpdate,
  settingsKeepRules,
  assetAdd,
  assetReplace,
  assetSwap,
  assetRename,
  assetDescribe,
  assetRemove,
] as const;
