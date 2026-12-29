/**
 * Two people changed one project since the version both had (`base`): puts both sets of changes into
 * one document (ADR-0036). What only one side touched is taken as it is. Where both set the same
 * value, mine stays, because it is the later one, and the clash is named. An element that one side
 * deleted and the other worked on stays. The result is checked in full; when it is not sound,
 * nothing is merged and the caller has to ask.
 */
import { current, isDraft, produce } from "immer";
import type { HistoryState } from "./history.ts";
import { createId, type IdFactory } from "./ids.ts";
import { mergeText, sameWords } from "./merge-text.ts";
import { type Role, rulesTaken } from "./rule-keepers.ts";
import { brokenRule } from "./rules.ts";
import type { RuneDocument } from "./schema/document.ts";
import type { RuneNode } from "./schema/nodes.ts";
import { followSizes, sameValue } from "./sizes.ts";
import { validateDocument } from "./validate.ts";

type Values = Record<string, unknown>;
type Ids = readonly string[];
type Sized = readonly [size: unknown, rest: Values];

export interface Clash {
  /** Where both changed the same: an element, or the name of a part of the project. */
  nodeId?: string;
  name: string;
  /**
   * `mine`: both set a value, mine is in the document. `kept`: one side deleted it, it stays.
   * `both`: both wrote something else in the place of the same words, and now both stand there.
   */
  kind: "mine" | "kept" | "both";
}

export type MergeResult =
  { ok: true; doc: RuneDocument; clashes: Clash[] } | { ok: false; message: string };

const isRecord = (v: unknown): v is Values =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isIds = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string") && new Set(v).size === v.length;
/** What tells the things in a list apart: effects and modes, languages, variants. */
const KEYS = ["id", "lang", "componentId"] as const;
/** The key by which each of these lists is a list of things, if there is one. */
const keyOf = (...lists: unknown[]) =>
  KEYS.find((key) =>
    lists.every((v) => Array.isArray(v) && isIds(v.map((x) => (isRecord(x) ? x[key] : null)))),
  );

/** Rows of a table or of the data, or the cells of a row. */
const isGrid = (v: unknown): v is unknown[] =>
  Array.isArray(v) &&
  v.every((x) => Array.isArray(x) || (isRecord(x) && ("cells" in x || "text" in x)));

/** Lists that say where something stands. To stand somewhere is not to be used. */
const PLACES = new Set(["children", "parentId", "size", "pageOrder", "layerOrder", "objectOrder"]);
/** Every text in what `side` has otherwise than `base`: the ids of what it has begun to use. */
function mentions(base: unknown, side: unknown, out = new Set<string>()): Set<string> {
  if (base === side || sameValue(base, side)) return out;
  if (typeof side === "string") out.add(side);
  else if (typeof side === "object" && side !== null)
    // In a film and in a scene the parent is somebody else's work that is needed.
    for (const [key, value] of Object.entries(side))
      if (!PLACES.has(key) || (key === "parentId" && !("children" in side)))
        mentions(isRecord(base) && isRecord(side) ? base[key] : undefined, value, out);
  return out;
}

/** The order of a list that both may have changed; places follow the neighbour, not the number. */
function mergeOrder(base: Ids, theirs: Ids, mine: Ids): string[] {
  const [inBase, inTheirs, inMine] = [new Set(base), new Set(theirs), new Set(mine)];
  const both = (list: Ids) => list.filter((x) => inBase.has(x) && inTheirs.has(x) && inMine.has(x));
  let out = theirs.filter((id) => !inBase.has(id) || inMine.has(id));
  // An order I changed is mine; what only they have keeps its place among the rest.
  if (!sameValue(both(mine), both(base))) {
    const order = both(mine);
    const shared = new Set(order);
    let at = 0;
    out = out.map((x) => (shared.has(x) ? (order[at++] as string) : x));
  }
  const has = new Set(out);
  for (const [i, id] of mine.entries()) {
    if (inBase.has(id) || has.has(id)) continue;
    const before = mine.slice(0, i).findLast((x) => has.has(x));
    out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, id);
    has.add(id);
  }
  return out;
}

class Merger {
  readonly clashes = new Map<string, Clash>();
  private readonly base: RuneDocument;
  private readonly theirs: RuneDocument;
  private readonly mine: RuneDocument;
  /** Nothing that one side deleted outside the page tree goes: the other may have begun to use it. */
  private readonly keepAll: boolean;
  /** Elements each side worked on. */
  private readonly byThem: ReadonlySet<string>;
  private readonly byMe: ReadonlySet<string>;
  /** With `keepAll`: what each side has begun to use. */
  private readonly used: ReadonlySet<string>;

  constructor(base: RuneDocument, theirs: RuneDocument, mine: RuneDocument, keepAll: boolean) {
    this.base = base;
    this.theirs = theirs;
    this.mine = mine;
    this.keepAll = keepAll;
    this.byThem = this.changed(theirs);
    this.byMe = this.changed(mine);
    this.used = keepAll ? mentions(base, mine, mentions(base, theirs)) : new Set();
  }

  private clash(key: string, clash: Clash): void {
    if (!this.clashes.has(key)) this.clashes.set(key, clash);
  }

  /** `about`: the thing a clash inside is reported for; null where nobody has to know. */
  private value(b: unknown, t: unknown, m: unknown, about: Clash | null): unknown {
    // What is in use has to be looked for inside, also where only one side changed something.
    const inside = this.used.size > 0 && isRecord(b) && isRecord(t) && isRecord(m);
    if (!inside && !(this.used.size > 0 && keyOf(b, t, m))) {
      if (sameValue(m, b)) return t;
      if (sameValue(t, b) || sameValue(t, m)) return m;
    }
    if (isRecord(t) && isRecord(m) && (isRecord(b) || b === undefined))
      return this.record(b ?? {}, t, m, about);
    const list = b ?? [];
    if (isIds(t) && isIds(m) && isIds(list)) return mergeOrder(list, t, m);
    const by = keyOf(list, t, m);
    if (by) {
      const ids = (all: unknown) => (all as Values[]).map((x) => x[by] as string);
      const byId = (all: unknown) =>
        Object.fromEntries((all as Values[]).map((x) => [x[by] as string, x]));
      const items = this.record(byId(list), byId(t), byId(m), about);
      const order = mergeOrder(ids(list), ids(t), ids(m));
      const rest = Object.keys(items).filter((id) => !order.includes(id));
      return [...order, ...rest].flatMap((id) => (items[id] ? [items[id]] : []));
    }
    if (isGrid(b) && isGrid(t) && isGrid(m) && b.length === t.length && b.length === m.length)
      return this.byPlace(b, t, m, about);
    if (about) this.clash(about.nodeId ?? about.name, about);
    // One side took it away and the other changed it: the change stays.
    return m === undefined ? t : m;
  }

  /** While nobody adds rows or columns, or takes them out, every cell is a value of its own. */
  private byPlace(b: unknown[], t: unknown[], m: unknown[], about: Clash | null): unknown[] {
    return t.map((theirs, i) => {
      const [was, mine] = [b[i], m[i]];
      const rows = Array.isArray(was) && Array.isArray(theirs) && Array.isArray(mine);
      return rows && was.length === theirs.length && was.length === mine.length
        ? this.byPlace(was, theirs, mine, about)
        : this.value(was, theirs, mine, about);
    });
  }

  private record(b: Values, t: Values, m: Values, about: Clash | null, deletes = true): Values {
    const out: Values = {};
    for (const key of new Set([...Object.keys(t), ...Object.keys(m)])) {
      const gone = Object.hasOwn(b, key) && !(Object.hasOwn(t, key) && Object.hasOwn(m, key));
      const back = gone && this.used.has(key) ? ((t[key] ?? m[key]) as Values) : undefined;
      if (back && about) this.clash(key, { name: String(back.name ?? key), kind: "kept" });
      const value =
        back || (gone && !deletes) ? (t[key] ?? m[key]) : this.value(b[key], t[key], m[key], about);
      if (value !== undefined) out[key] = value;
    }
    return out;
  }

  /** Copies in other sizes: the id of the master's element each was made from. */
  private copies(doc: RuneDocument): Map<string, { of: string; page: string }> {
    const out = new Map<string, { of: string; page: string }>();
    for (const page of Object.values(doc.pages))
      for (const [of, copy] of Object.entries(page.size?.links ?? {}))
        out.set(copy, { of, page: page.id });
    return out;
  }

  /** Elements somebody worked on. What merely followed a master is not a change. */
  private changed(to: RuneDocument): Set<string> {
    const out = new Set<string>();
    const copies = this.copies(to);
    const own = (doc: RuneDocument, id: string) => {
      const page = copies.get(id)?.page;
      return (page && doc.pages[page]?.size?.own?.[id]) || [];
    };
    for (const [id, node] of Object.entries(to.nodes)) {
      const old = this.base.nodes[id];
      if (old === node) continue;
      if (copies.has(id)) {
        const now = own(to, id);
        if (!sameValue(now, own(this.base, id)) || (old && now.length && !sameValue(old, node)))
          out.add(id);
      } else if (!old || !sameValue({ ...old, children: 0 }, { ...node, children: 0 })) out.add(id);
    }
    return out;
  }

  /** Which elements the merged document has. */
  private alive(): Set<string> {
    const { base, theirs, mine } = this;
    const out = new Set<string>();
    for (const id of Object.keys({ ...theirs.nodes, ...mine.nodes }))
      if (!base.nodes[id] || (theirs.nodes[id] && mine.nodes[id])) out.add(id);
    for (const [other, deleter] of [
      [theirs, mine],
      [mine, theirs],
    ] as const) {
      const worked = new Set(other === theirs ? this.byThem : this.byMe);
      const gone = (id: string) =>
        base.nodes[id] !== undefined && !deleter.nodes[id] && other.nodes[id] !== undefined;
      // A page or component that was changed keeps its elements as well.
      for (const kind of ["pages", "components"] as const)
        for (const [id, item] of Object.entries(other[kind] ?? {})) {
          const was = base[kind]?.[id];
          if (!was || deleter[kind]?.[id] || !gone(item.rootId)) continue;
          if (this.used.has(id) || !sameValue(was, item)) worked.add(item.rootId);
        }
      for (const id of this.used) if (gone(id)) worked.add(id);
      const copies = this.copies(other);
      const copiesOf = new Map<string, string[]>();
      for (const [copy, { of }] of copies) copiesOf.set(of, [...(copiesOf.get(of) ?? []), copy]);
      const todo = Object.keys(other.nodes).filter(
        (id) => (worked.has(id) || !base.nodes[id]) && other.nodes[id],
      );
      const seen = new Set<string>();
      const keepTree = (id: string) => {
        if (!gone(id) || out.has(id)) return;
        out.add(id);
        for (const child of other.nodes[id]?.children ?? []) keepTree(child);
        for (const copy of copiesOf.get(id) ?? []) todo.push(copy);
      };
      for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
        // Everything it stands in has to stay, up to what is there anyway.
        for (let at: string | null = id; at; at = other.nodes[at]?.parentId ?? null) {
          if (seen.has(at)) break;
          seen.add(at);
          if (gone(at) && !out.has(at)) {
            const { name, type } = other.nodes[at] as RuneNode;
            this.clash(at, { nodeId: at, name: name ?? type, kind: "kept" });
            keepTree(at);
          }
          const master = copies.get(at)?.of;
          if (master && gone(master) && gone(id)) todo.push(master);
        }
      }
    }
    return out;
  }

  private node(id: string): RuneNode {
    const [b, t, m] = [this.base.nodes[id], this.theirs.nodes[id], this.mine.nodes[id]];
    if (!t || !m) return { ...((t ?? m) as RuneNode) };
    if (t === m || (b && sameValue(m, b))) return { ...t };
    if (b && sameValue(t, b)) return { ...m };
    const clash: Clash = { nodeId: id, name: m.name ?? m.type, kind: "mine" };
    // A copy that merely followed its master on one side is made again anyway.
    const about = this.byThem.has(id) && this.byMe.has(id) ? clash : null;
    // Another kind of element has other values: they cannot be mixed.
    if (!b || t.type !== m.type) {
      if (!b || (t.type !== b.type && m.type !== b.type)) this.clash(id, clash);
      return { ...(b && m.type === b.type ? t : m) };
    }
    const { children: _b, props: bp, ...bRest } = b;
    const { children: _t, props: tp, ...tRest } = t;
    const { children: _m, props: mp, ...mRest } = m;
    const rest = this.record(bRest as Values, tRest as Values, mRest as Values, about);
    return { ...rest, children: [], props: this.props(bp, tp, mp, about) } as unknown as RuneNode;
  }

  private props(b: Values, t: Values, m: Values, about: Clash | null): Values {
    const words = [b.text, t.text, m.text];
    if (!words.every((w) => typeof w === "string")) return this.record(b, t, m, about);
    const { text: _b, runs: br, ...bRest } = b;
    const { text: _t, runs: tr, ...tRest } = t;
    const { text: _m, runs: mr, ...mRest } = m;
    const out = this.record(bRest, tRest, mRest, about);
    const pick = (from: Values) => {
      out.text = from.text;
      if (from.runs !== undefined) out.runs = from.runs;
    };
    // Formatting counts letters, so words and formatting are one value.
    const same = (x: Values) => x.text === b.text && sameValue(x.runs, br);
    if (same(m) || (m.text === t.text && sameValue(mr, tr))) pick(t);
    else if (same(t)) pick(m);
    else if (!br && !tr && !mr) {
      const three = words as [string, string, string];
      out.text = mergeText(...three);
      if (about?.nodeId && sameWords(...three))
        this.clash(about.nodeId, { ...about, kind: "both" });
    } else {
      if (about) this.clash(about.nodeId as string, about);
      pick(m);
    }
    return out;
  }

  /** Films and scenes list each layer and object once, those that came back too. */
  private listAll(all: unknown, things: string, order: string): void {
    for (const [id, item] of Object.entries((all ?? {}) as Record<string, Values>)) {
      const there = item[things] as Values;
      const listed = item[order] as string[];
      const missing = Object.keys(there).filter((x) => !listed.includes(x));
      if (missing.length === 0 && listed.every((x) => Object.hasOwn(there, x))) continue;
      const next = listed.filter((x) => Object.hasOwn(there, x));
      const rows = [this.theirs, this.mine].map(
        (d) =>
          ((d as unknown as Values)[order === "layerOrder" ? "compositions" : "scenes"] ??
            {}) as Record<string, Values>,
      );
      for (const x of missing) {
        const row = rows.map((r) => (r[id]?.[order] ?? []) as string[]).find((r) => r.includes(x));
        const before = row?.slice(0, row.indexOf(x)).findLast((y) => next.includes(y));
        next.splice(before === undefined ? 0 : next.indexOf(before) + 1, 0, x);
        this.clash(x, { name: String((there[x] as Values).name), kind: "kept" });
      }
      (all as Values)[id] = { ...item, [order]: next };
    }
  }

  /** One took a language out while the other wrote in it: then it stays. Otherwise its words go. */
  private languages(merged: RuneDocument["languages"]): RuneDocument["languages"] {
    if (!merged) return merged;
    const { list, texts = {}, pages = {} } = merged;
    const out = { list: [...list], texts: { ...texts }, pages: { ...pages } };
    for (const lang of new Set([...Object.keys(texts), ...Object.keys(pages)])) {
      if (list.some((l) => l.lang === lang)) continue;
      const wrote = (["texts", "pages"] as const).some((shelf) =>
        Object.entries(merged[shelf]?.[lang] ?? {}).some(
          ([id, words]) => !sameValue(words, this.base.languages?.[shelf]?.[lang]?.[id]),
        ),
      );
      const entry = [this.theirs, this.mine]
        .flatMap((d) => d.languages?.list ?? [])
        .find((l) => l.lang === lang);
      if (wrote && entry) {
        out.list.push(entry);
        this.clash(lang, { name: lang, kind: "kept" });
      } else {
        delete out.texts[lang];
        delete out.pages[lang];
      }
    }
    return {
      list: out.list,
      ...(Object.keys(out.texts).length > 0 && { texts: out.texts }),
      ...(Object.keys(out.pages).length > 0 && { pages: out.pages }),
    };
  }

  private tree(): Record<string, RuneNode> {
    const { base, theirs, mine } = this;
    const nodes: Record<string, RuneNode> = {};
    const alive = this.alive();
    for (const id of alive) nodes[id] = this.node(id);
    const parentIn = (doc: RuneDocument, id: string) => doc.nodes[id]?.parentId;
    for (const node of Object.values(nodes)) {
      if (node.parentId === null || nodes[node.parentId]) continue;
      const next = [parentIn(theirs, node.id), parentIn(mine, node.id)].find((p) => p && nodes[p]);
      if (next) node.parentId = next;
    }
    // Two moves into each other: theirs stays.
    for (const start of alive) {
      const path = new Set<string>();
      let at: string | null = start;
      while (at && !path.has(at)) {
        path.add(at);
        at = nodes[at]?.parentId ?? null;
      }
      if (!at) continue;
      const ring: string[] = [];
      for (let id = at; !ring.includes(id); id = (nodes[id] as RuneNode).parentId as string)
        ring.push(id);
      for (const id of ring) {
        const old = parentIn(theirs, id);
        if (!old || !nodes[old] || old === nodes[id]?.parentId) continue;
        (nodes[id] as RuneNode).parentId = old;
        this.clash(id, { nodeId: id, name: nodes[id]?.name ?? "", kind: "kept" });
      }
    }
    const inside = new Map<string, string[]>();
    for (const node of Object.values(nodes)) {
      if (!node.parentId) continue;
      const list = inside.get(node.parentId);
      if (list) list.push(node.id);
      else inside.set(node.parentId, [node.id]);
    }
    for (const node of Object.values(nodes)) {
      const members = inside.get(node.id) ?? [];
      const own = new Set(members);
      const list = (doc: RuneDocument) => doc.nodes[node.id]?.children;
      const [t, m] = [list(theirs) ?? list(mine) ?? [], list(mine) ?? list(theirs) ?? []];
      const order = mergeOrder(list(base) ?? [], t, m).filter((id) => own.has(id));
      const placed = new Set(order);
      for (const id of members) {
        if (placed.has(id)) continue;
        // Brought back, or put back: beside the neighbour it had.
        const row = t.includes(id) ? t : m;
        const before = row.slice(0, row.indexOf(id)).findLast((x) => placed.has(x));
        order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, id);
        placed.add(id);
      }
      node.children = order;
    }
    return nodes;
  }

  /** The table of copies again, for the elements there are now. */
  private sizes(pages: RuneDocument["pages"], nodes: Record<string, RuneNode>): void {
    for (const [id, page] of Object.entries(pages)) {
      if (!page.size) continue;
      const links: Record<string, string> = {};
      for (const doc of [this.base, this.theirs, this.mine])
        for (const [m, f] of Object.entries(doc.pages[id]?.size?.links ?? {}))
          if (nodes[m] && nodes[f]) links[m] = f;
      const own = Object.entries(page.size.own ?? {}).filter(([f]) => nodes[f]);
      const removed = (page.size.removed ?? []).filter((m) => nodes[m] && !links[m]);
      pages[id] = {
        ...page,
        size: {
          of: page.size.of,
          links,
          ...(own.length > 0 && { own: Object.fromEntries(own) }),
          ...(removed.length > 0 && { removed }),
        },
      };
    }
  }

  run(): RuneDocument {
    const { base, theirs, mine, keepAll } = this;
    const nodes = this.tree();
    const part = (key: "pages" | "components"): Values => {
      const [b, t, m] = [base[key] ?? {}, theirs[key] ?? {}, mine[key] ?? {}];
      const out: Values = {};
      for (const id of Object.keys({ ...t, ...m })) {
        const item = (m[id] ?? t[id]) as { rootId: string; name: string };
        if (!nodes[item.rootId]) continue;
        if (!t[id] || !m[id]) {
          out[id] = t[id] ?? m[id];
          continue;
        }
        // The notes on copies are put in order by themselves; nobody has to know.
        const [[bs, bi], [ts, ti], [ms, mi]] = [b[id], t[id], m[id]].map((x) => {
          const { size, ...rest } = (x ?? {}) as Values;
          return [size, rest] as const;
        }) as [Sized, Sized, Sized];
        const size = this.value(bs, ts, ms, null);
        const rest = this.value(bi, ti, mi, { name: item.name, kind: "mine" }) as Values;
        out[id] = size === undefined ? rest : { ...rest, size };
      }
      return out;
    };
    const pages = part("pages") as RuneDocument["pages"];
    this.sizes(pages, nodes);
    // Two people add a page called the same.
    const slugs = new Set<string>();
    for (const id of [...theirs.pageOrder, ...mine.pageOrder]) {
      const page = pages[id];
      if (!page || (theirs.pages[id] && slugs.has(page.slug) && !mine.pages[id])) continue;
      if (theirs.pages[id]) slugs.add(page.slug);
    }
    for (const id of mine.pageOrder) {
      const page = pages[id];
      if (!page || theirs.pages[id]) continue;
      let slug = page.slug;
      for (let n = 2; slugs.has(slug); n++) slug = `${page.slug || "page"}-${n}`;
      slugs.add(slug);
      if (slug !== page.slug) pages[id] = { ...page, slug };
    }
    const order = mergeOrder(base.pageOrder, theirs.pageOrder, mine.pageOrder);
    const pageOrder = [...new Set([...order, ...Object.keys(pages)])].filter((id) => pages[id]);
    const components = part("components");

    const names = [base, theirs, mine].map((d) => d.meta.name);
    if (new Set(names).size === 3) this.clash("meta", { name: "Project name", kind: "mine" });
    const out: Values = {};
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const parts = [base, theirs, mine].map((d) => (d as unknown as Values)[key]);
      // The last colour mode or variable took the whole part along.
      const [b, t, m] = keepAll && isRecord(parts[0]) ? parts.map((x) => x ?? {}) : parts;
      const about: Clash | null = key === "meta" ? null : { name: key, kind: "mine" };
      if (key === "nodes") out.nodes = nodes;
      else if (key === "pages") out.pages = pages;
      else if (key === "pageOrder") out.pageOrder = pageOrder;
      else if (key === "components") out.components = components;
      else if (key === "dna" && keepAll && isRecord(b) && isRecord(t) && isRecord(m))
        out.dna = this.deep(b, t, m, { name: key, kind: "mine" });
      else if (isRecord(b) && isRecord(t) && isRecord(m) && key !== "meta" && key !== "settings")
        out[key] = this.record(b, t, m, about, !keepAll);
      else out[key] = this.value(b, t, m, about);
    }
    this.listAll(out.compositions, "layers", "layerOrder");
    this.listAll(out.scenes, "objects", "objectOrder");
    const languages = this.languages(out.languages as RuneDocument["languages"]);
    if (languages?.list.length) out.languages = languages;
    else delete out.languages;
    return out as unknown as RuneDocument;
  }

  /** As `record`, where nothing goes at any depth. */
  private deep(b: Values, t: Values, m: Values, about: Clash): Values {
    const out = this.record(b, t, m, about, false);
    for (const key of Object.keys(out)) {
      const [x, y, z] = [b[key], t[key], m[key]];
      if (isRecord(x) && isRecord(y) && isRecord(z)) out[key] = this.deep(x, y, z, about);
    }
    return out;
  }
}

export interface MergeOptions {
  ids?: IdFactory;
  /** Of the person in the organisation of the project, as for `commit`. */
  role?: Role | undefined;
}

export function mergeDocuments(
  base: RuneDocument,
  theirs: RuneDocument,
  mine: RuneDocument,
  { ids = createId, role }: MergeOptions = {},
): MergeResult {
  if (base === mine || sameValue(base, mine)) return { ok: true, doc: theirs, clashes: [] };
  if (base === theirs || sameValue(base, theirs)) return { ok: true, doc: mine, clashes: [] };
  let message = "";
  // What one side deleted may be in use on the other by now; then it is brought back.
  for (const keepAll of [false, true]) {
    const merger = new Merger(base, theirs, mine, keepAll);
    try {
      const raw = merger.run();
      // The copies in other sizes are made again from their masters. With new page objects around
      // the same elements nothing counts as changed by hand.
      const again = (doc: RuneDocument): RuneDocument => ({
        ...doc,
        pages: Object.fromEntries(Object.entries(doc.pages).map(([id, p]) => [id, { ...p }])),
      });
      const merged = produce(raw, (draft) => {
        followSizes(again(raw), draft, { actor: "user", ids });
      });
      const checked = validateDocument(isDraft(merged) ? current(merged) : merged);
      if (!checked.ok) {
        message = checked.issues[0]?.message ?? "The two versions do not fit together";
        continue;
      }
      const broken = brokenRule(theirs, merged, "user");
      if (broken) return { ok: false, message: broken.message };
      // The server would refuse it, and nothing of this person would get there any more.
      const taken = rulesTaken(theirs, merged, role);
      if (taken) return { ok: false, message: taken.message };
      return { ok: true, doc: merged, clashes: [...merger.clashes.values()] };
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
  }
  return { ok: false, message };
}

type Path = readonly (string | number)[];

function changedPaths(a: unknown, b: unknown, at: string[], out: string[][]): void {
  if (a === b || sameValue(a, b)) return;
  if (isRecord(a) && isRecord(b))
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
      changedPaths(a[key], b[key], [...at, key], out);
  else out.push(at);
}

/**
 * The steps that can still be taken back or made again after others' changes came in: those that
 * touch nothing the others touched, up to the first that does.
 */
export function historyAfter(
  history: HistoryState,
  before: RuneDocument,
  after: RuneDocument,
): HistoryState {
  const paths: string[][] = [];
  changedPaths(before, after, [], paths);
  const touched = new Set(paths.map((p) => p.join("\n")));
  const above = new Set(
    paths.flatMap((p) => p.slice(0, -1).map((_, i) => p.slice(0, i + 1).join("\n"))),
  );
  const hit = (path: Path) => {
    const keys = path.map(String);
    return (
      above.has(keys.join("\n")) ||
      keys.some((_, i) => touched.has(keys.slice(0, i + 1).join("\n")))
    );
  };
  const free = (list: HistoryState["past"]) => {
    const last = list.findLastIndex((e) =>
      [...e.patches, ...e.inversePatches].some((p) => hit(p.path)),
    );
    return list.slice(last + 1);
  };
  return { ...history, past: free(history.past), future: free(history.future) };
}
