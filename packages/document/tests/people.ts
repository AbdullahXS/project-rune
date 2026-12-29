/** For merging.test.ts: a design with linked sizes, and people who edit it at random. */
import {
  commit,
  createDocument,
  type RuneDocument as Doc,
  type IdFactory,
  isContainerType,
  type Operation,
  type RuneNode,
  sequentialIds,
  textOf,
} from "../src/index.ts";

/** Somebody with a copy of the project. */
export interface Person {
  name: string;
  local: Doc;
  nextId(): string;
  edit(ops: Operation[]): boolean;
}

export const idsFor = (txId: string): IdFactory => {
  let n = 0;
  return (prefix) => `${prefix}_${txId}x${String(++n).padStart(4, "0")}`;
};

/** For every copy in a size: the page and the master's element it was made from. */
export const originOf = (doc: Doc): Map<string, string> =>
  new Map(
    Object.values(doc.pages).flatMap((page) =>
      Object.entries(page.size?.links ?? {}).map(([m, f]): [string, string] => [
        f,
        `${page.id}|${m}`,
      ]),
    ),
  );

export const under = (doc: Doc, id: string): string[] => [
  id,
  ...(doc.nodes[id]?.children ?? []).flatMap((c) => under(doc, c)),
];

export type Random = () => number;
/** mulberry32 */
export function random(seed: number): Random {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: Random, list: readonly T[]): T | undefined =>
  list[Math.floor(r() * list.length)];

export const BOARD = "n_board01";
export const op = (type: string, params: unknown): Operation => ({ type, params });
export const must = (doc: Doc, ops: Operation[], id = "setup1"): Doc => {
  const r = commit(doc, ops, { actor: "user", ids: idsFor(id) });
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.doc;
};

/** A master of 1000 × 1000 with one area per person, two more sizes of it, and `extra` texts. */
export function design(names: readonly string[], sizes = 2, extra = 0): Doc {
  let doc = createDocument({
    name: "Campaign",
    kind: "graphic",
    ids: sequentialIds("d"),
    now: "2026-01-01T00:00:00.000Z",
  });
  const page = doc.pages[doc.pageOrder[0]!]!;
  const place = (left: number, top: number) => ({
    base: { position: "absolute", left, top, width: 200, height: 60 },
  });
  const area = (name: string, i: number) => ({
    id: `n_${name}area1`,
    type: "frame",
    style: place(20 + i * 300, 20),
    children: [
      {
        id: `n_${name}head1`,
        type: "heading",
        props: { text: "one two three" },
        style: place(0, 0),
      },
      { id: `n_${name}text1`, type: "text", props: { text: "four five six seven" } },
      {
        id: `n_${name}fram1`,
        type: "frame",
        children: [{ id: `n_${name}text2`, type: "text", props: { text: "eight nine ten" } }],
      },
    ],
  });
  doc = must(doc, [
    op("page.update", { pageId: page.id, artboard: { width: 1000, height: 1000 } }),
    op("node.insert", {
      parentId: page.rootId,
      node: {
        id: BOARD,
        type: "section",
        style: { base: { position: "relative", width: 1000, height: 1000 } },
        children: [
          ...names.map(area),
          ...Array.from({ length: extra / 100 }, (_, i) => ({
            id: `n_group${i}`,
            type: "frame",
            children: Array.from({ length: 99 }, (_, j) => ({
              id: `n_extra${i * 99 + j}`,
              type: "text",
              props: { text: `extra ${j}` },
              style: place((j * 37) % 900, (j * 53) % 900),
            })),
          })),
        ],
      },
    }),
  ]);
  for (let i = 0; i < sizes; i++) {
    doc = must(
      doc,
      [
        op("sizes.add", {
          pageId: page.id,
          newPageId: `p_size0${i}`,
          name: `Size ${i}`,
          slug: `size-${i}`,
          artboard: { width: 500 + i * 100, height: 800 },
        }),
      ],
      `setsize${i}`,
    );
  }
  return doc;
}

/** The master's element for one in a size, or itself. */
const origin = (doc: Doc, id: string): string => originOf(doc).get(id)?.split("|")[1] ?? id;

/** One edit of this person. `apart`: only their own elements, though in the same page. */
export function act(person: Person, r: Random, apart: boolean): boolean {
  const doc = person.local;
  const me = person.name;
  const tx = person.nextId();
  const derived = originOf(doc);
  const mine = (id: string) => id !== BOARD && (!apart || origin(doc, id).startsWith(`n_${me}`));
  const all = Object.values(doc.nodes).filter((n) => n.parentId !== null && mine(n.id));
  const master = all.filter((n) => !derived.has(n.id));
  const words = (list: RuneNode[]) => list.filter((n) => n.type === "text" || n.type === "heading");
  const boxes = [...master.filter((n) => isContainerType(n.type)), doc.nodes[BOARD]!];
  const at = (box: RuneNode, less = 0) => Math.floor(r() * (box.children.length + 1 - less));

  const style = (node?: RuneNode) =>
    node && [
      op("node.updateStyle", {
        nodeId: node.id,
        target: r() < 0.9 ? "base" : "hover",
        set: pick(r, [
          { left: Math.floor(r() * 900) },
          { opacity: Math.round(r() * 100) / 100 },
          {
            backgroundColor: `#${Math.floor(r() * 0xffffff)
              .toString(16)
              .padStart(6, "0")}`,
          },
          { fontSize: 10 + Math.floor(r() * 80) },
          { color: { token: "color.accent" } },
        ]),
      }),
    ];
  const text = (node?: RuneNode) => {
    if (!node) return undefined;
    const list = textOf(node)!.split(" ");
    const i = Math.floor(r() * (list.length + 1));
    if (r() < 0.2 && list.length > 2) list.splice(i, 1);
    else list.splice(i, 0, `w${tx}`);
    return [op("node.updateProps", { nodeId: node.id, props: { text: list.join(" ") } })];
  };
  const insert = () => {
    const box = pick(r, boxes)!;
    const id = `n_${tx}a`;
    const node =
      r() < 0.6
        ? { id, type: "text", props: { text: `new w${tx} words here` } }
        : {
            id,
            type: "frame",
            children: [{ id: `n_${tx}b`, type: "text", props: { text: "in it" } }],
          };
    return [op("node.insert", { parentId: box.id, index: at(box), node })];
  };
  const move = () => {
    const node = pick(r, master);
    const box = pick(
      r,
      boxes.filter((b) => node && !under(doc, node.id).includes(b.id)),
    );
    if (!node || !box) return undefined;
    const less = box.children.includes(node.id) ? 1 : 0;
    return [op("node.move", { nodeId: node.id, parentId: box.id, index: at(box, less) })];
  };
  const group = () => {
    const box = pick(r, boxes)!;
    const two = box.children.filter(mine).slice(0, 2);
    if (two.length < 2) return undefined;
    const id = `n_${tx}g`;
    return [
      op("node.insert", { parentId: box.id, index: at(box), node: { id, type: "frame" } }),
      ...two.map((nodeId, index) => op("node.move", { nodeId, parentId: id, index })),
    ];
  };
  const some = (list: RuneNode[]) => pick(r, list);
  const inSize = all.filter((n) => derived.has(n.id));
  const dice = r() * 100;
  const ops =
    dice < 24
      ? style(some(master))
      : dice < 44
        ? text(some(words(master)))
        : dice < 58
          ? insert()
          : dice < 61
            ? some(master) && [op("node.duplicate", { nodeId: some(master)!.id })]
            : dice < 65
              ? some(master) && [op("node.delete", { nodeId: some(master)!.id })]
              : dice < 73
                ? move()
                : dice < 77
                  ? group()
                  : dice < 84
                    ? style(some(inSize))
                    : dice < 88
                      ? text(some(words(inSize)))
                      : dice < 90
                        ? some(inSize) && [op("node.delete", { nodeId: some(inSize)!.id })]
                        : dice < 93
                          ? some(master) && [
                              op("node.rename", { nodeId: some(master)!.id, name: tx }),
                            ]
                          : dice < 95
                            ? some(words(master)) && [
                                op("node.setRules", {
                                  nodeId: some(words(master))!.id,
                                  rules: { size: { min: 8, max: 60 + Math.floor(r() * 60) } },
                                }),
                              ]
                            : dice < 98
                              ? [
                                  op("token.upsert", {
                                    group: "color",
                                    key: apart ? `${me}color` : "accent",
                                    value: { value: `#${tx.slice(-4)}00` },
                                  }),
                                ]
                              : [
                                  op("page.add", {
                                    pageId: `p_${tx}`,
                                    name: tx,
                                    slug: tx,
                                    index: Math.floor(r() * (doc.pageOrder.length + 1)),
                                  }),
                                ];
  return ops ? person.edit(ops) : false;
}
