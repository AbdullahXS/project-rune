/** The contents of the Insert picker: sections and parts that suit the page, searchable. */
import { commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { generator, type VectorGenerator, vectorAsset } from "@rune/generate";
import {
  createAssetSink,
  PATTERN_CATEGORIES,
  PATTERNS,
  type PatternDefinition,
} from "@rune/patterns";
import { BLOCKS, type BlockDefinition } from "@rune/patterns/blocks";
import { type KeyboardEvent, Suspense, useMemo, useState } from "react";
import { openCreate } from "../create/state.ts";
import { Region } from "../engine/Region.tsx";
import { entriesOf } from "../entries/index.ts";
import { FrameThumb } from "../features/projects/FrameThumb.tsx";
import { type WorkspaceId, workspaceOf } from "../workspaces/registry.ts";
import { setupOf, type InsertTab as Tab } from "../workspaces/setup.ts";
import { blockPreview, insertBlock, insertPattern } from "./insert-pattern.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";
import "../features/projects/projects.css";
import "./insert-picker.css";

const TAB_LABEL: Record<Exclude<Tab, "work">, string> = {
  sections: "Sections",
  ui: "UI kit",
  graphic: "Graphics",
};

const CATEGORY_LABEL: Record<(typeof PATTERN_CATEGORIES)[number], string> = {
  navigation: "Navigation",
  hero: "Hero",
  "social-proof": "Proof",
  features: "Features",
  gallery: "Gallery",
  team: "Team",
  pricing: "Pricing",
  faq: "FAQ",
  cta: "Call to action",
  contact: "Contact",
  footer: "Footer",
};

interface Entry {
  id: string;
  name: string;
  category: string;
  text: string;
  preview(dna: RuneDocument["dna"]): RuneDocument;
  insert(): { ok: boolean; message?: string };
}

/** A whole section shown at desktop width. */
function sectionPreview(dna: RuneDocument["dna"], pattern: PatternDefinition): RuneDocument {
  const doc = createDocument({ name: "Preview", dna });
  const page = doc.pages[doc.pageOrder[0] as string]!;
  const assets = createAssetSink(dna, createId);
  const node = pattern.build({ dna, assets });
  const result = commit(
    doc,
    [...assets.operations(), { type: "node.insert", params: { parentId: page.rootId, node } }],
    { actor: "user", ids: createId },
  );
  return result.ok ? result.doc : doc;
}

/** A code for cameras in the colours it will first have. */
function codePreview(dna: RuneDocument["dna"]): RuneDocument {
  const doc = createDocument({ name: "Preview", dna });
  const { rootId } = doc.pages[doc.pageOrder[0] as string]!;
  const asset = vectorAsset(generator("qr-code") as VectorGenerator, { seed: 1 });
  const node = {
    type: "vector" as const,
    name: "QR code",
    props: { assetId: asset.id },
    style: { base: { width: 320, height: 320 } },
  };
  const result = commit(
    doc,
    [
      { type: "asset.add", params: { asset } },
      { type: "node.insert", params: { parentId: rootId, node } },
    ],
    { actor: "user", ids: createId },
  );
  return result.ok ? result.doc : doc;
}

const previews = new WeakMap<RuneDocument["dna"], Map<string, RuneDocument>>();

function previewOf(dna: RuneDocument["dna"], entry: Entry) {
  let cache = previews.get(dna);
  if (!cache) {
    cache = new Map();
    previews.set(dna, cache);
  }
  let doc = cache.get(entry.id);
  if (!doc) {
    doc = entry.preview(dna);
    cache.set(entry.id, doc);
  }
  return doc;
}

/** Arrow keys move between the cards, as they would in a menu. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  let next: number | undefined;
  if (step !== undefined) next = (Math.max(at, 0) + step + items.length) % items.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = items.length - 1;
  if (next === undefined) return;
  event.preventDefault();
  items[next]?.focus();
}

export default function InsertPanel({
  start,
  onDone,
}: {
  /** The tab that was asked for; null opens the first of the workspace. */
  start: Tab | null;
  onDone: () => void;
}) {
  const store = useEditorStore();
  const dna = useEditor((s) => s.doc.dna);
  const workspace = useEditor((s) => workspaceOf(s.doc));
  const first = setupOf(workspace.id).insert;
  const labelOf = (t: Tab) => (t === "work" ? workspace.label : TAB_LABEL[t]);
  const onArtboard = useEditor((s) => Boolean(s.doc.pages[s.activePageId]?.artboard));
  // Whole sections belong to pages that flow; everything else can be used anywhere.
  const parts = BLOCKS.some((b) => b.suits.includes(workspace.id));
  const tabs = [...new Set<Tab>([...first, "ui", "graphic", "sections"])].filter(
    (t) => (t !== "sections" || !onArtboard) && (t !== "work" || parts),
  );
  const [tab, setTab] = useState<Tab>(start && tabs.includes(start) ? start : (tabs[0] as Tab));
  const libraries = entriesOf("insert").filter(
    (l) => l.suits?.(workspace.id as WorkspaceId) ?? true,
  );
  const [libraryId, setLibraryId] = useState<string | null>(null);
  const library = libraries.find((l) => l.id === libraryId);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const all = useMemo(() => {
    const sections: Entry[] = PATTERN_CATEGORIES.flatMap((category) =>
      PATTERNS.filter((p) => p.category === category).map((p) => ({
        id: p.id,
        name: p.name,
        category: CATEGORY_LABEL[category],
        text: `${p.name} ${p.description} ${p.keywords.join(" ")}`,
        preview: (d: RuneDocument["dna"]) => sectionPreview(d, p),
        insert: () => insertPattern(store, p.id),
      })),
    );
    const parts = BLOCKS.map((b: BlockDefinition) => ({
      block: b,
      id: b.id,
      name: b.name,
      category: b.category,
      text: `${b.name} ${b.keywords}`,
      preview: (d: RuneDocument["dna"]) => blockPreview(d, b),
      insert: () => insertBlock(store, b),
    }));
    // Its words are asked for first: a code that leads nowhere is of no use on a page.
    const code: Entry = {
      id: "qr-code",
      name: "QR code",
      category: "Codes",
      text: "QR code scan camera link address wifi",
      preview: codePreview,
      insert: () => {
        openCreate(store, null, "qr-code");
        return { ok: true };
      },
    };
    const suits = (b: BlockDefinition) => b.suits.includes(workspace.id);
    return {
      work: parts.filter((p) => suits(p.block)),
      sections,
      ui: parts.filter((p) => p.block.group === "ui"),
      graphic: [...parts.filter((p) => p.block.group === "graphic"), code],
    } satisfies Record<Tab, Entry[]>;
  }, [store, workspace.id]);

  const needle = query.trim().toLocaleLowerCase();
  const categories = [...new Set(all[tab].map((e) => e.category))];
  const matches = (e: Entry) =>
    !needle || `${e.text} ${e.category}`.toLocaleLowerCase().includes(needle);
  const here = all[tab].filter((e) => (!category || e.category === category) && matches(e));
  // Words look through every library: what this one holds comes first.
  const elsewhere = needle ? tabs.flatMap((t) => all[t]).filter(matches) : [];
  const shown = [...new Map([...here, ...elsewhere].map((e) => [e.id, e])).values()];

  return (
    <div className="insert-panel">
      <div className="insert-source">
        {tabs.length + libraries.length > 1 ? (
          <fieldset>
            <legend className="sr-only">Library</legend>
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={t === tab && !library}
                onClick={() => {
                  setLibraryId(null);
                  setTab(t);
                  setCategory("");
                }}
              >
                {labelOf(t)}
              </button>
            ))}
            {libraries.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={l === library}
                onClick={() => {
                  setLibraryId(l.id);
                  setProblem(null);
                }}
              >
                {l.label}
              </button>
            ))}
          </fieldset>
        ) : null}
        {library ? null : (
          <fieldset className="insert-categories">
            <legend className="sr-only">Category</legend>
            {["", ...categories].map((c) => (
              <button
                key={c || "all"}
                type="button"
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
              >
                {c || "All"}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      <div className="insert-main">
        <input
          type="search"
          className="input"
          aria-label="Search the insert library"
          placeholder="Search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // biome-ignore lint/a11y/noAutofocus: the picker was just opened to search it
          autoFocus
        />
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        {library ? (
          <Region key={library.id} name={library.label}>
            <Suspense fallback={<p className="insert-empty">Loading…</p>}>
              <library.Component query={query.trim()} onDone={onDone} />
            </Suspense>
          </Region>
        ) : shown.length === 0 ? (
          <p className="insert-empty">No matches</p>
        ) : (
          <div className="insert-grid" role="menu" aria-label={labelOf(tab)} onKeyDown={moveFocus}>
            {shown.map((entry) => {
              const doc = previewOf(dna, entry);
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  className="insert-card"
                  onClick={() => {
                    const r = entry.insert();
                    if (r.ok) onDone();
                    else setProblem(r.message ?? "That could not be inserted.");
                  }}
                >
                  <span className="insert-name">{entry.name}</span>
                  <FrameThumb
                    doc={doc}
                    pageId={doc.pageOrder[0] as string}
                    className="insert-thumb"
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
