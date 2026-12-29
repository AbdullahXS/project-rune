import * as fc from "fast-check";
import { applyPatches } from "immer";
import { describe, expect, it } from "vitest";
import {
  type Actor,
  commit,
  createDocument,
  createHistory,
  createTable,
  DEFAULT_FORM,
  type HistoryState,
  type Operation,
  type RuneDocument,
  record,
  redo,
  sequentialIds,
  undo,
  validateDocument,
} from "../src/index.ts";
import { insert, mustCommit, NOW } from "./helpers.ts";

const KINDS = [
  "insertSection",
  "insertFrame",
  "insertText",
  "insertHeading",
  "insertButton",
  "insertLink",
  "insertTree",
  "delete",
  "move",
  "duplicate",
  "style",
  "props",
  "rename",
  "hide",
  "setLocked",
  "tokenUpsert",
  "tokenDelete",
  "pageAdd",
  "pageDelete",
  "pageReorder",
  "motion",
  "pageDuplicate",
  "componentCreate",
  "componentInstance",
  "componentOverride",
  "componentDetach",
  "componentDelete",
  "anchor",
  "garbage",
  "insertFull",
  "fill",
  "link",
  "unlink",
  "pageLayout",
  "artboard",
  "sizeAdd",
] as const;
type Kind = (typeof KINDS)[number];

/** Frames that hold only their own content, linked boxes, parent pages and sizes: often, together. */
const CONTAINERS: Kind[] = [
  "insertSection",
  "insertTree",
  "insertFrame",
  "insertText",
  "insertFull",
  "insertFull",
  "fill",
  "fill",
  "link",
  "link",
  "link",
  "unlink",
  "move",
  "move",
  "move",
  "delete",
  "duplicate",
  "style",
  "setLocked",
  "anchor",
  "componentCreate",
  "componentInstance",
  "componentDetach",
  "pageAdd",
  "pageDuplicate",
  "pageDelete",
  "pageLayout",
  "artboard",
  "sizeAdd",
];

interface Intent {
  kind: Kind;
  a: number;
  b: number;
  c: number;
  d: number;
  actor: Actor;
}

const intentOf = (kinds: readonly Kind[]): fc.Arbitrary<Intent> =>
  fc.record({
    kind: fc.constantFrom(...kinds),
    a: fc.nat(1000),
    b: fc.nat(1000),
    c: fc.nat(1000),
    d: fc.nat(1000),
    actor: fc.constantFrom<Actor>("user", "user", "ai", "system"),
  });

const STYLE_CANDIDATES: [string, unknown][] = [
  ["paddingTop", 12],
  ["paddingTop", "12px"],
  ["paddingTop", { token: "space.md" }],
  ["paddingTop", { token: "space.nope" }],
  ["paddingTop", { token: "color.accent" }],
  ["backgroundColor", { token: "color.accent" }],
  ["backgroundColor", { token: "color.deleteme" }],
  ["backgroundColor", "#ff0000"],
  ["backgroundColor", "red"],
  ["color", { token: "color.text" }],
  ["width", "calc(100% - 1px)"],
  ["width", "50%"],
  ["opacity", 0.5],
  ["opacity", 3],
  ["fontFamily", { token: "font.body" }],
  ["textStyle", { token: "text.h1" }],
  ["boxShadow", { token: "shadow.md" }],
  ["boxShadow", "0 0 1px red"],
  ["boxShadow", []],
  ["boxShadow", [{ x: 0, y: 1, blur: -2, spread: 0, color: "#000000" }]],
  ["boxShadow", [{ x: 0, y: 1, blur: 2, spread: 0, color: "url(x)" }]],
  ["unknownKey", 1],
  ["display", "flex"],
  ["display", "javascript:1"],
];

function nodesOf(doc: RuneDocument) {
  return Object.keys(doc.nodes);
}
const pick = <T>(arr: readonly T[], n: number): T | undefined =>
  arr.length ? arr[n % arr.length] : undefined;

/** Properties of a frame that draws something of its own instead of children. */
const full = (doc: RuneDocument, n: number): Record<string, unknown> =>
  [
    { form: DEFAULT_FORM },
    { table: createTable([["A", "B"], ["1"]], doc.dna) },
    { contents: { levels: [{ style: { token: "text.h1" } }] } },
  ][n % 3] as Record<string, unknown>;

/** Turn an abstract intent into concrete ops against the current doc. */
function toOps(doc: RuneDocument, it: Intent): Operation[] {
  const ids = nodesOf(doc);
  const containers = ids.filter((i) =>
    ["root", "section", "frame"].includes(doc.nodes[i]?.type as string),
  );
  const roots = Object.values(doc.pages).map((p) => p.rootId);
  const nonRoot = ids.filter((i) => doc.nodes[i]?.type !== "root");
  const anyNode = pick(ids, it.a) as string;
  const target = pick(nonRoot, it.a) ?? anyNode;
  const parent = pick(containers, it.b) as string;
  const rootParent = pick(roots, it.b) as string;
  const idx = it.c % 4 === 3 ? it.c : it.c % 3;
  const insert = (parentId: string, node: Record<string, unknown>) => ({
    type: "node.insert",
    params: { parentId, index: idx % 5 === 4 ? undefined : idx, node },
  });
  switch (it.kind) {
    case "insertSection":
      return [insert(rootParent, { type: "section" })];
    case "insertFrame":
      return [insert(parent, { type: "frame", style: { base: { gap: { token: "space.sm" } } } })];
    case "insertText":
      return [insert(parent, { type: "text", props: { text: `t${it.d}` } })];
    case "insertHeading":
      return [insert(parent, { type: "heading", props: { text: "H", level: 1 + (it.d % 7) } })];
    case "insertButton":
      return [
        insert(parent, {
          type: "button",
          props: { label: "B", href: it.d % 2 ? "https://x.io" : "javascript:alert(1)" },
        }),
      ];
    case "insertLink":
      return [
        insert(parent, {
          type: "link",
          props: { text: "L", href: ["#a", "/p", "data:text/html,x", "mailto:a@b.co"][it.d % 4] },
        }),
      ];
    case "insertTree":
      return [
        insert(rootParent, {
          type: "section",
          children: [
            {
              type: "frame",
              children: [{ type: "text" }, { type: "heading" }, { type: "button" }],
            },
            { type: it.d % 5 === 0 ? "section" : "divider" },
          ],
        }),
      ];
    case "delete":
      return [{ type: "node.delete", params: { nodeId: target } }];
    case "move":
      return [
        {
          type: "node.move",
          params: { nodeId: target, parentId: parent, ...(it.d % 3 ? { index: it.c % 4 } : {}) },
        },
      ];
    case "duplicate":
      return [{ type: "node.duplicate", params: { nodeId: target } }];
    case "style": {
      const [key, value] = STYLE_CANDIDATES[it.c % STYLE_CANDIDATES.length] as [string, unknown];
      const targets = ["base", "tablet", "mobile", "hover"];
      return [
        {
          type: "node.updateStyle",
          params: {
            nodeId: target,
            target: targets[it.d % 4],
            set: { [key]: value },
            ...(it.d % 5 === 0 ? { unset: ["paddingTop", "color"] } : {}),
          },
        },
      ];
    }
    case "props": {
      const sets: Record<string, unknown>[] = [
        { text: "hello" },
        { level: 3 },
        { level: 9 },
        { href: "https://ok.dev" },
        { href: "javascript:void(0)" },
        { label: "Go" },
        { tag: "nav" },
        { bogus: 1 },
      ];
      return [
        { type: "node.updateProps", params: { nodeId: target, props: sets[it.c % sets.length] } },
      ];
    }
    case "rename":
      return [
        { type: "node.rename", params: { nodeId: target, name: it.d % 3 ? `n${it.d}` : null } },
      ];
    case "hide":
      return [{ type: "node.setHidden", params: { nodeId: target, hidden: it.d % 2 === 0 } }];
    case "setLocked":
      return [{ type: "node.setLocked", params: { nodeId: target, locked: it.d % 3 !== 0 } }];
    case "motion":
      return [
        {
          type: "node.updateMotion",
          params: {
            nodeId: target,
            motion:
              it.d % 3
                ? {
                    entrance: {
                      preset: "fade",
                      duration: { token: it.d % 2 ? "duration.base" : "duration.zzz" },
                    },
                  }
                : null,
          },
        },
      ];
    case "tokenUpsert": {
      const key = ["accent", "deleteme", "extra", "constructor"][it.c % 4] as string;
      if (it.d % 3 === 0)
        return [{ type: "token.upsert", params: { group: "space", key, value: it.d } }];
      return [
        { type: "token.upsert", params: { group: "color", key, value: { value: "#12ab34" } } },
      ];
    }
    case "tokenDelete": {
      const group = ["color", "space", "font", "text", "duration"][it.c % 5] as string;
      const keysOf = Object.keys(
        (doc.dna as unknown as Record<string, Record<string, unknown>>)[group] ?? {},
      );
      const key = pick(keysOf, it.a) ?? "nope";
      const other = pick(keysOf, it.b);
      return [
        {
          type: "token.delete",
          params: {
            path: `${group}.${key}`,
            ...(it.d % 2 && other ? { reassignTo: `${group}.${other}` } : {}),
          },
        },
      ];
    }
    case "anchor":
      return [
        {
          type: "node.setAnchor",
          params: { nodeId: target, anchor: it.d % 5 ? `a${it.d % 3}` : null },
        },
      ];
    case "pageDuplicate":
      return [
        {
          type: "page.duplicate",
          params: { pageId: pick(doc.pageOrder, it.a), name: "Copy", slug: `s${it.d % 6}` },
        },
      ];
    case "componentCreate":
      return [{ type: "component.create", params: { nodeId: target, name: "C" } }];
    case "componentInstance": {
      const id = pick(Object.keys(doc.components ?? {}), it.a) ?? "c_missing00";
      return [
        insert(it.d % 3 ? parent : rootParent, { type: "instance", props: { componentId: id } }),
      ];
    }
    case "componentOverride": {
      const instances = ids.filter((i) => doc.nodes[i]?.type === "instance");
      return [
        {
          type: "node.updateProps",
          params: {
            nodeId: pick(instances, it.a) ?? target,
            props: {
              overrides: { [anyNode]: it.d % 2 ? { text: "over" } : { href: "javascript:x" } },
            },
          },
        },
      ];
    }
    case "componentDetach": {
      const instances = ids.filter((i) => doc.nodes[i]?.type === "instance");
      return [
        { type: "component.detach", params: { instanceId: pick(instances, it.a) ?? target } },
      ];
    }
    case "componentDelete":
      return [
        {
          type: "component.delete",
          params: { componentId: pick(Object.keys(doc.components ?? {}), it.a) ?? "c_missing00" },
        },
      ];
    case "pageAdd":
      return [{ type: "page.add", params: { name: "P", slug: `s${it.d % 6}` } }];
    case "pageDelete":
      return [{ type: "page.delete", params: { pageId: pick(doc.pageOrder, it.a) as string } }];
    case "pageReorder": {
      const order = [...doc.pageOrder];
      order.reverse();
      if (it.d % 4 === 0) order.pop();
      return [{ type: "page.reorder", params: { pageOrder: order } }];
    }
    case "insertFull":
      return [
        insert(parent, {
          type: "frame",
          props: full(doc, it.d),
          ...(it.c % 7 === 0 && { children: [{ type: "text" }] }),
        }),
      ];
    case "fill": {
      const frames = ids.filter((i) => doc.nodes[i]?.type === "frame");
      return [
        {
          type: "node.updateProps",
          params: {
            nodeId: pick(frames, it.a) ?? target,
            ...(it.b % 4 ? { props: full(doc, it.d) } : { unset: ["form", "table", "contents"] }),
          },
        },
      ];
    }
    case "link": {
      const from = ids.filter((i) =>
        it.d % 2 ? doc.nodes[i]?.type === "text" : "table" in (doc.nodes[i]?.props ?? {}),
      );
      const to = ids.filter((i) => doc.nodes[i]?.type === (it.d % 2 ? "text" : "frame"));
      return [
        {
          type: "flow.link",
          params: { fromId: pick(from, it.a) ?? target, toId: pick(to, it.b) ?? target },
        },
      ];
    }
    case "unlink": {
      const linked = Object.values(doc.flows ?? {}).flatMap((flow) => flow.boxes);
      return [
        {
          type: "flow.unlink",
          params: { nodeId: pick(linked, it.a) ?? target, rest: it.d % 2 === 0 },
        },
      ];
    }
    case "pageLayout":
      return [
        {
          type: "page.layout",
          params: {
            pageId: pick(doc.pageOrder, it.a),
            ...(it.d % 3 ? { role: it.d % 3 === 1 ? "parent" : null } : {}),
            ...(it.c % 3 ? { parent: it.c % 3 === 1 ? pick(doc.pageOrder, it.b) : null } : {}),
          },
        },
      ];
    case "artboard":
      return [
        {
          type: "page.update",
          params: {
            pageId: pick(doc.pageOrder, it.a),
            artboard: it.d % 4 ? { width: 400 + it.d, height: 300 + it.c } : null,
          },
        },
      ];
    case "sizeAdd":
      return [
        {
          type: "sizes.add",
          params: {
            pageId: pick(doc.pageOrder, it.a),
            name: "Size",
            slug: `s${it.d % 6}`,
            artboard: { width: 400 + it.d, height: 300 + it.c },
          },
        },
      ];
    case "garbage":
      return [
        {
          type: it.d % 2 ? "node.explode" : "node.delete",
          params: { nodeId: "n_missing00001", x: it.c },
        },
      ];
  }
}

function lockedProtected(doc: RuneDocument): Set<string> {
  const out = new Set<string>();
  const walk = (id: string, locked: boolean) => {
    const n = doc.nodes[id];
    if (!n) return;
    const l = locked || n.locked === true;
    if (l) out.add(id);
    for (const c of n.children) walk(c, l);
  };
  for (const p of Object.values(doc.pages)) walk(p.rootId, false);
  return out;
}

/** What is on sizes whose master changed: a size follows, even into what is locked only there. */
function following(before: RuneDocument, after: RuneDocument): Set<string> {
  const tree = (doc: RuneDocument, id: string): string[] => [
    id,
    ...(doc.nodes[id]?.children ?? []).flatMap((child) => tree(doc, child)),
  ];
  return new Set(
    Object.values(before.pages).flatMap((page) => {
      const master = before.pages[page.size?.of ?? ""]?.rootId;
      const changed =
        master && tree(before, master).some((id) => before.nodes[id] !== after.nodes[id]);
      return changed ? tree(before, page.rootId) : [];
    }),
  );
}

/** A sheet with a form, a table that runs on, a list of contents, an empty frame and two texts. */
function sheet(doc: RuneDocument): RuneDocument {
  const pageId = doc.pageOrder[0]!;
  const id = (n: number) => `n_begin${n}`.padEnd(12, "0");
  const frame = (n: number, props = {}) => ({ id: id(n), type: "frame", props });
  const text = (n: number) => ({ id: id(n), type: "text", props: { text: `Words ${n}` } });
  const children = [
    ...[0, 1, 2].map((n) => frame(n, full(doc, n))),
    ...[3, 4].map((n) => frame(n)),
    ...[5, 6].map(text),
  ];
  return mustCommit(doc, [
    { type: "page.update", params: { pageId, artboard: { width: 800, height: 600 } } },
    insert(doc.pages[pageId]!.rootId, { id: id(7), type: "section", children }),
    { type: "flow.link", params: { fromId: id(1), toId: id(3), flowId: "w_begin00001" } },
  ]);
}

async function sessions(
  kinds: readonly Kind[],
  numRuns: number,
  begin = (doc: RuneDocument) => doc,
) {
  // The last three: accepted steps while there are such frames, linked boxes or sizes.
  const stats = { ok: 0, failed: 0, aiOk: 0, nodes: 0, full: 0, flows: 0, sizes: 0 };
  await fc.assert(
    fc.property(
      fc.array(fc.array(intentOf(kinds), { minLength: 1, maxLength: 3 }), {
        minLength: 8,
        maxLength: 30,
      }),
      (steps) => {
        const ids = sequentialIds("m");
        const initial = begin(createDocument({ name: "M", ids, now: NOW }));
        let doc = initial;
        let history: HistoryState = createHistory(1000);
        const snapshots: RuneDocument[] = [];
        for (const group of steps) {
          const actor = (group[0] as Intent).actor;
          const ops = group.flatMap((it) => toOps(doc, it));
          const before = structuredClone(doc);
          const protectedIds = lockedProtected(doc);
          const result = commit(doc, ops, { actor, ids });
          if (!result.ok) {
            // guarantee 2
            expect(doc).toEqual(before);
            stats.failed++;
            expect(result.error.opIndex).toBeGreaterThanOrEqual(0);
            continue;
          }
          stats.ok++;
          if (actor === "ai") stats.aiOk++;
          const props = Object.values(doc.nodes).map((n) => n.props);
          if (props.some((p) => "form" in p || "table" in p || "contents" in p)) stats.full++;
          if (doc.flows) stats.flows++;
          if (Object.values(doc.pages).some((page) => page.size)) stats.sizes++;
          stats.nodes = Math.max(stats.nodes, Object.keys(result.doc.nodes).length);
          // guarantee 1
          const v = validateDocument(result.doc);
          if (!v.ok)
            throw new Error(
              `invalid: ${JSON.stringify(v.issues.slice(0, 3))} ops=${JSON.stringify(ops)}`,
            );
          // guarantee 3 (per step)
          expect(applyPatches(result.doc, result.inversePatches)).toEqual(before);
          expect(applyPatches(before, result.patches)).toEqual(result.doc);
          // guarantee 4
          if (actor === "ai") {
            const followed = following(doc, result.doc);
            for (const id of protectedIds) {
              if (!followed.has(id)) expect(result.doc.nodes[id]).toEqual(before.nodes[id]);
            }
            // A new size of a page takes over the locks of its master.
            const masters = new Map(
              Object.values(result.doc.pages).flatMap((page) =>
                Object.entries(page.size?.links ?? {}).map(([master, id]) => [id, master]),
              ),
            );
            for (const [id, n] of Object.entries(result.doc.nodes)) {
              const from = before.nodes[id] ?? before.nodes[masters.get(id) ?? ""];
              if (n.locked) expect(from?.locked).toBe(true);
            }
          }
          history = record(history, {
            label: "x",
            actor,
            patches: result.patches,
            inversePatches: result.inversePatches,
            at: snapshots.length * 10_000,
          });
          if (result.patches.length > 0) snapshots.push(doc);
          doc = result.doc;
        }
        // undo everything in reverse
        const final = doc;
        let cur = doc;
        for (let i = snapshots.length - 1; i >= 0; i--) {
          const u = undo(history, cur);
          if (!u) throw new Error("history exhausted");
          expect(u.doc).toEqual(snapshots[i]);
          cur = u.doc;
          history = u.history;
        }
        expect(cur).toEqual(initial);
        // redo everything
        for (let i = 0; i < snapshots.length; i++) {
          const r = redo(history, cur);
          if (!r) throw new Error("redo exhausted");
          cur = r.doc;
          history = r.history;
        }
        expect(cur).toEqual(final);
        expect(validateDocument(cur).ok).toBe(true);
      },
    ),
    { numRuns },
  );
  console.info(JSON.stringify(stats));
  return stats;
}

describe("model-based random edit sessions", () => {
  it("keeps every guarantee over random commit sequences with undo/redo", async () => {
    const stats = await sessions(KINDS, 600);
    // the generator must actually exercise success paths, not just failures
    expect(stats.ok).toBeGreaterThan(500);
    expect(stats.aiOk).toBeGreaterThan(50);
    expect(stats.failed).toBeGreaterThan(200);
  }, 60_000);

  it("keeps them around forms, tables, linked boxes, parent pages and sizes", async () => {
    const stats = await sessions(CONTAINERS, 400, sheet);
    expect(stats.ok).toBeGreaterThan(500);
    expect(stats.aiOk).toBeGreaterThan(50);
    expect(stats.full).toBeGreaterThan(500);
    expect(stats.flows).toBeGreaterThan(200);
    expect(stats.sizes).toBeGreaterThan(200);
  }, 120_000);
});
