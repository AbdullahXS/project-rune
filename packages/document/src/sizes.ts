/**
 * One design in many sizes. A page with `size` follows its master page: after every transaction
 * its elements are made again from the master's, except the values it was given itself. The
 * layout rules (pin, fill, hug, keep ratio, minimum and maximum) are ordinary styles and travel
 * with them; only free elements without a pin are placed and scaled by proportion.
 */
import { current } from "immer";
import { releaseBoxes } from "./editorial/flows.ts";
import type { DocDraft, OpContext } from "./ops/core.ts";
import type { Page, RuneDocument } from "./schema/document.ts";
import type { RuneNode } from "./schema/nodes.ts";
import type { PageSize } from "./schema/sizes.ts";
import { resolveToken } from "./tokens.ts";

type Values = Record<string, unknown>;

/** Style properties that only make sense together: one exception covers them all. */
const PLACE = ["position", "left", "top", "right", "bottom", "width", "height", "pin"];
const FIELDS = [
  "name",
  "hidden",
  "locked",
  "motion",
  "a11y",
  "anchor",
  "modes",
  "interactions",
  "bind",
  "rules",
] as const;
const LENGTHS =
  /^(gap|rowGap|columnGap|padding|margin|borderRadius$|border.*Width|minWidth|minHeight|maxWidth|maxHeight)/;

export interface SizeFit {
  from: { width: number; height: number };
  to: { width: number; height: number };
}

const round = (n: number) => Math.round(n);

/** The base style of a master element as it starts out in another size. */
function fitStyle(node: RuneNode, depth: number, fit: SizeFit, doc: RuneDocument): Values {
  const base: Values = { ...node.style.base };
  const sx = fit.to.width / fit.from.width;
  const sy = fit.to.height / fit.from.height;
  const s = Math.min(sx, sy);
  const num = (key: string) => (typeof base[key] === "number" ? (base[key] as number) : undefined);
  const w = num("width");
  const h = num("height");
  const board = depth === 1 && w === fit.from.width && h === fit.from.height;
  if (s === 1 && sx === sy) return base;
  if (board) {
    base.width = fit.to.width;
    base.height = fit.to.height;
  } else if (!base.pin) {
    const art = node.type === "vector" || node.type === "image" || node.type === "icon";
    // What covers the page goes on covering it; drawings otherwise keep their shape.
    const fullX = w !== undefined && w >= fit.from.width * 0.95;
    const fullY = h !== undefined && h >= fit.from.height * 0.95;
    const nextW = w === undefined ? undefined : round(w * (fullX || !art ? (fullX ? sx : s) : s));
    const nextH = h === undefined ? undefined : round(h * (fullY || !art ? (fullY ? sy : s) : s));
    if (base.position === "absolute") {
      // On the page itself the centre keeps its share; deeper down everything shrinks alike.
      const onPage = depth <= 2;
      const place = (key: "left" | "top", own: number | undefined, next: number | undefined) => {
        const at = num(key);
        if (at === undefined) return;
        const k = !onPage ? s : key === "left" ? sx : sy;
        base[key] =
          own === undefined || next === undefined
            ? round(at * k)
            : round((at + own / 2) * k - next / 2);
      };
      place("left", w, nextW);
      place("top", h, nextH);
    }
    if (nextW !== undefined) base.width = nextW;
    if (nextH !== undefined) base.height = nextH;
  }
  for (const key of Object.keys(base)) {
    const v = num(key);
    if (v !== undefined && LENGTHS.test(key)) {
      base[key] = key === "borderRadius" && v >= 999 ? v : round(v * s);
    }
  }
  const ref = base.textStyle as { token?: string } | undefined;
  const styled = ref?.token
    ? (resolveToken(doc.dna, ref.token) as { size?: number } | undefined)?.size
    : undefined;
  const type = num("fontSize") ?? styled;
  if (type !== undefined) {
    const range = node.rules?.size;
    // A derived size stays inside what the rules allow.
    const next = Math.min(
      range?.max ?? 400,
      Math.max(range?.min ?? 6, Math.round(type * s * 10) / 10),
    );
    if (num("fontSize") !== undefined || next !== type) base.fontSize = next;
  }
  return base;
}

/** Points ids of master elements (in interactions and the like) at this size's elements. */
function remap(value: unknown, links: Record<string, string>): unknown {
  if (typeof value === "string") return Object.hasOwn(links, value) ? links[value] : value;
  if (Array.isArray(value)) return value.map((v) => remap(v, links));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remap(v, links)]));
}

/** A node as a flat list of the values that can be excepted one by one. */
function valuesOf(node: RuneNode): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const key of FIELDS) if (node[key] !== undefined) out.set(key, node[key]);
  for (const [key, value] of Object.entries(node.props)) out.set(`props.${key}`, value);
  for (const [target, style] of Object.entries(node.style)) {
    const place: Values = {};
    for (const [key, value] of Object.entries(style ?? {})) {
      if (PLACE.includes(key)) place[key] = value;
      else out.set(`style.${target}.${key}`, value);
    }
    if (Object.keys(place).length > 0) out.set(`style.${target}.place`, place);
  }
  return out;
}

function derived(
  node: RuneNode,
  depth: number,
  fit: SizeFit,
  doc: RuneDocument,
  links: Record<string, string>,
): RuneNode {
  const made = {
    ...node,
    style: { ...node.style, base: fitStyle(node, depth, fit, doc) },
  } as RuneNode;
  if (made.interactions) made.interactions = remap(made.interactions, links) as never;
  return made;
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameValue((a as Values)[k], (b as Values)[k]))
  );
}

/** The ids under `rootId` with their depth, parents first. */
function walk(doc: RuneDocument, rootId: string): Map<string, number> {
  const out = new Map<string, number>();
  const visit = (id: string, depth: number) => {
    const node = doc.nodes[id];
    if (!node || out.has(id)) return;
    out.set(id, depth);
    for (const child of node.children) visit(child, depth + 1);
  };
  visit(rootId, 0);
  return out;
}

const fitOf = (master: Page, page: Page): SizeFit => ({
  from: master.artboard!,
  to: page.artboard!,
});

/** Writes the values of `want` that `node` does not own. */
function write(node: RuneNode, want: RuneNode, owned: ReadonlySet<string>): void {
  const have = valuesOf(node);
  const wanted = valuesOf(want);
  const record = node as unknown as Values;
  for (const key of new Set([...have.keys(), ...wanted.keys()])) {
    if (owned.has(key) || sameValue(have.get(key), wanted.get(key))) continue;
    const value = structuredClone(wanted.get(key));
    const [group, a, b] = key.split(".");
    if (group === "props") {
      const props = node.props as Values;
      if (value === undefined) delete props[a!];
      else props[a!] = value;
    } else if (group === "style") {
      const style = node.style as unknown as Record<string, Values>;
      style[a!] ??= {};
      const target = style[a!]!;
      if (b === "place") {
        for (const prop of PLACE) delete target[prop];
        Object.assign(target, value);
      } else if (value === undefined) delete target[b!];
      else target[b!] = value;
      if (a !== "base" && Object.keys(target).length === 0) delete style[a!];
    } else if (value === undefined) delete record[key];
    else record[key] = value;
  }
}

/** Notes what this transaction changed in a size itself: those are its exceptions from now on. */
function noteOwn(before: RuneDocument, now: RuneDocument, draft: DocDraft, pageId: string): void {
  const was = before.pages[pageId]?.size;
  const page = now.pages[pageId]!;
  const size = draft.pages[pageId]!.size as PageSize;
  if (!was || was.of !== size.of) return;
  const master = now.pages[size.of]!;
  const fit = fitOf(master, page);
  const inPage = walk(now, page.rootId);
  const inMaster = walk(now, master.rootId);
  const back = new Map(Object.entries(was.links).map(([m, f]) => [f, m]));
  const mark = (id: string, key: string) => {
    size.own ??= {};
    size.own[id] ??= [];
    if (!size.own[id]!.includes(key)) size.own[id]!.push(key);
  };
  const gone = new Set<string>();
  for (const [m, f] of Object.entries(was.links)) {
    if (size.links[m] !== f) continue;
    const old = before.nodes[f];
    const node = now.nodes[f];
    if (!node || !inPage.has(f)) {
      if (inMaster.has(m)) gone.add(m);
      delete size.links[m];
      if (size.own) delete size.own[f];
      continue;
    }
    if (!old || old === node || !inMaster.has(m)) continue;
    const source = now.nodes[m]!;
    const want = valuesOf(derived(source, inMaster.get(m)!, fit, now, size.links));
    const had = valuesOf(old);
    const has = valuesOf(node);
    const board = inMaster.get(m) === 1;
    for (const key of new Set([...had.keys(), ...has.keys()])) {
      if (sameValue(had.get(key), has.get(key)) || sameValue(has.get(key), want.get(key))) continue;
      // The full-bleed section of a resized page follows the page's size, not a choice.
      if (board && key === "style.base.place") {
        const a = has.get(key) as Values;
        if (a.width === page.artboard!.width && a.height === page.artboard!.height) continue;
      }
      mark(f, key);
    }
    if (node.parentId !== old.parentId) mark(f, "place");
    const linked = (children: string[]) => children.filter((c) => back.has(c));
    const stayed = linked(old.children).filter((c) => node.children.includes(c));
    const order = linked(node.children).filter((c) => stayed.includes(c));
    if (order.join() !== stayed.join()) mark(f, "order");
  }
  // Only the top of what was taken out is remembered; its contents come back with it.
  for (const m of gone) {
    const parent = now.nodes[m]?.parentId;
    if (parent && gone.has(parent)) continue;
    size.removed ??= [];
    if (!size.removed.includes(m)) size.removed.push(m);
  }
}

function dropSubtree(draft: DocDraft, id: string): void {
  const node = draft.nodes[id];
  if (!node) return;
  const ids = [...walk(current(draft) as RuneDocument, id).keys()];
  releaseBoxes(draft, ids);
  const parent = node.parentId ? draft.nodes[node.parentId] : undefined;
  if (parent) parent.children = parent.children.filter((c) => c !== id);
  for (const each of ids) delete draft.nodes[each];
}

/** Moves the elements that go on out of a container that is about to go, to where it stood. */
function keepInside(draft: DocDraft, id: string, keep: ReadonlySet<string>): void {
  const container = draft.nodes[id];
  const parent = container?.parentId ? draft.nodes[container.parentId] : undefined;
  if (!container || !parent) return;
  const out: string[] = [];
  const visit = (nodeId: string) => {
    const node = draft.nodes[nodeId];
    if (!node) return;
    const stay: string[] = [];
    for (const child of node.children) {
      if (keep.has(child)) out.push(child);
      else {
        stay.push(child);
        visit(child);
      }
    }
    if (stay.length !== node.children.length) node.children = stay;
  };
  visit(id);
  for (const child of out) draft.nodes[child]!.parentId = parent.id;
  parent.children.splice(parent.children.indexOf(id), 0, ...out);
}

/** Makes one size agree with its master again, keeping its exceptions and its own elements. */
function follow(draft: DocDraft, pageId: string, ctx: OpContext): void {
  const now = current(draft) as RuneDocument;
  const page = now.pages[pageId]!;
  const size = draft.pages[pageId]!.size as PageSize;
  const master = now.pages[size.of]!;
  const fit = fitOf(master, page);
  const inMaster = walk(now, master.rootId);
  const left = new Set<string>();
  for (const [id] of inMaster) {
    const parent = now.nodes[id]!.parentId;
    // What was taken out of a group before the group went is still here, and stays.
    const here = now.nodes[size.links[id] ?? ""] !== undefined;
    if (size.removed?.includes(id) || (parent && left.has(parent) && !here)) left.add(id);
  }
  if (size.removed) {
    size.removed = size.removed.filter((id) => inMaster.has(id));
    if (size.removed.length === 0) delete size.removed;
  }

  // Elements the master no longer has, or that this size leaves out.
  const links = size.links;
  for (const [m, f] of Object.entries({ ...links })) {
    if (inMaster.has(m) && !left.has(m)) continue;
    delete links[m];
    if (size.own) delete size.own[f];
    keepInside(
      draft,
      f,
      new Set(
        Object.keys(links)
          .filter((id) => inMaster.has(id) && !left.has(id))
          .map((id) => links[id]!),
      ),
    );
    const tree = draft.nodes[f] ? walk(current(draft) as RuneDocument, f) : new Map();
    const linked = new Set(Object.values(current(draft).pages[pageId]!.size!.links));
    // Something added only here keeps its container.
    if ([...tree.keys()].every((id) => id === f || linked.has(id) || !draft.nodes[id])) {
      dropSubtree(draft, f);
    }
  }

  const wanted = [...inMaster.keys()].filter((id) => !left.has(id));
  const made = new Set<string>();
  for (const m of wanted) {
    if (links[m] && draft.nodes[links[m]!]) continue;
    links[m] = ctx.ids("n");
    made.add(m);
  }
  const plain = { ...current(draft).pages[pageId]!.size!.links };
  for (const m of wanted) {
    const source = now.nodes[m]!;
    const f = links[m]!;
    const want = derived(source, inMaster.get(m)!, fit, now, plain);
    const parentId = source.parentId && m !== master.rootId ? links[source.parentId]! : null;
    if (made.has(m)) {
      draft.nodes[f] = { ...structuredClone(want), id: f, parentId, children: [] } as RuneNode;
      if (parentId) draft.nodes[parentId]!.children.push(f);
      continue;
    }
    if (ctx.actor === "ai" && draft.nodes[f]!.locked) continue;
    const owned = new Set(size.own?.[f] ?? []);
    write(draft.nodes[f] as RuneNode, want, owned);
    const node = draft.nodes[f]!;
    if (parentId && node.parentId !== parentId && !owned.has("place")) {
      const old = draft.nodes[node.parentId!];
      if (old) old.children = old.children.filter((c) => c !== f);
      draft.nodes[parentId]!.children.push(f);
      node.parentId = parentId;
    }
  }

  // Order as in the master; elements of this size alone keep their places.
  for (const m of wanted) {
    const f = links[m]!;
    if (size.own?.[f]?.includes("order")) continue;
    const node = draft.nodes[f]!;
    const order = now.nodes[m]!.children.map((c) => links[c]).filter(
      (c): c is string => c !== undefined && node.children.includes(c),
    );
    const linked = new Set(order);
    let at = 0;
    const next = node.children.map((c) => (linked.has(c) ? order[at++]! : c));
    if (next.join() !== node.children.join()) node.children = next;
  }
  if (size.own && Object.keys(size.own).length === 0) delete size.own;
}

/** Run at the end of every transaction, so that no edit can leave a size behind. */
export function followSizes(before: RuneDocument, draft: DocDraft, ctx: OpContext): void {
  if (!Object.values(draft.pages).some((p) => p.size)) return;
  const ids = Object.keys(draft.pages).filter((id) => draft.pages[id]!.size);
  for (const id of ids) {
    const page = draft.pages[id]!;
    const master = draft.pages[page.size!.of];
    // Without its master (or a size to follow) a page simply stands on its own.
    if (!master?.artboard || master.size || !page.artboard) delete page.size;
  }
  for (const id of ids) {
    if (!draft.pages[id]?.size) continue;
    const now = current(draft) as RuneDocument;
    const page = now.pages[id]!;
    const master = now.pages[page.size!.of]!;
    const touched =
      page !== before.pages[id] ||
      master !== before.pages[master.id] ||
      [master.rootId, page.rootId].some((root) =>
        [...walk(now, root).keys()].some((n) => now.nodes[n] !== before.nodes[n]),
      ) ||
      Object.values(page.size!.links).some((n) => !now.nodes[n]);
    if (!touched) continue;
    noteOwn(before, now, draft, id);
    follow(draft, id, ctx);
  }
}

export interface SizeException {
  /** This size's element, or the master's for one that was left out. */
  nodeId: string;
  /** Null: the element was left out. */
  key: string | null;
}

export function sizeExceptions(doc: RuneDocument, pageId: string): SizeException[] {
  const size = doc.pages[pageId]?.size;
  if (!size) return [];
  return [
    ...Object.entries(size.own ?? {}).flatMap(([nodeId, keys]) =>
      keys.map((key) => ({ nodeId, key })),
    ),
    ...(size.removed ?? []).map((nodeId) => ({ nodeId, key: null })),
  ];
}

/** The master of a set of sizes first, then its other sizes in page order. */
export function sizeSet(doc: RuneDocument, pageId: string): string[] {
  const master = doc.pages[pageId]?.size?.of ?? pageId;
  return [master, ...doc.pageOrder.filter((id) => doc.pages[id]?.size?.of === master)];
}
