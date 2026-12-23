import * as fc from "fast-check";
import { applyPatches } from "immer";
import { describe, expect, it } from "vitest";
import {
  type Actor,
  commit,
  createDocument,
  createHistory,
  type HistoryState,
  type Operation,
  type RuneDocument,
  record,
  redo,
  sequentialIds,
  undo,
  validateDocument,
} from "../src/index.ts";
import { NOW } from "./helpers.ts";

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
] as const;

interface Intent {
  kind: (typeof KINDS)[number];
  a: number;
  b: number;
  c: number;
  d: number;
  actor: Actor;
}

const intentArb: fc.Arbitrary<Intent> = fc.record({
  kind: fc.constantFrom(...KINDS),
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

const stats = { ok: 0, failed: 0, aiOk: 0, nodes: 0 };

describe("model-based random edit sessions", () => {
  it("keeps every guarantee over random commit sequences with undo/redo", async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.array(intentArb, { minLength: 1, maxLength: 3 }), {
          minLength: 8,
          maxLength: 30,
        }),
        (steps) => {
          const ids = sequentialIds("m");
          const initial = createDocument({ name: "M", ids, now: NOW });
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
              for (const id of protectedIds) {
                expect(result.doc.nodes[id]).toEqual(before.nodes[id]);
              }
              for (const [id, n] of Object.entries(result.doc.nodes)) {
                if (n.locked) expect(before.nodes[id]?.locked).toBe(true);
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
      { numRuns: 600 },
    );
    // the generator must actually exercise success paths, not just failures
    expect(stats.ok).toBeGreaterThan(500);
    expect(stats.aiOk).toBeGreaterThan(50);
    expect(stats.failed).toBeGreaterThan(200);
    console.info(JSON.stringify(stats));
  }, 60_000);
});
