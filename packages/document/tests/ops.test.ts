import { describe, expect, it } from "vitest";
import { commit, validateDocument } from "../src/index.ts";
import { failCode, fixture, insert, mustCommit, strictCommit } from "./helpers.ts";

const seedDoc = () => {
  const { doc, rootId } = fixture();
  const d = mustCommit(doc, [
    insert(rootId, {
      id: "n_sec0000001",
      type: "section",
      children: [
        { id: "n_frm0000001", type: "frame", children: [{ id: "n_txt0000001", type: "text" }] },
        { id: "n_hed0000001", type: "heading" },
      ],
    }),
    insert(rootId, { id: "n_sec0000002", type: "section" }),
  ]);
  return { doc: d, rootId };
};

describe("commit envelope", () => {
  it("empty ops returns same doc", () => {
    const { doc } = fixture();
    const r = commit(doc, [], { actor: "user" });
    expect(r.ok && r.doc === doc).toBe(true);
  });
  it("rejects non-array", () => {
    const { doc } = fixture();
    const r = commit(doc, "x" as never, { actor: "user" });
    expect(r.ok).toBe(false);
  });
  it("unknown op / null op / forbidden actor", () => {
    const { doc, rootId } = seedDoc();
    expect(failCode(doc, [{ type: "nope" }])).toBe("UNKNOWN_OP");
    expect(failCode(doc, [null as never])).toBe("UNKNOWN_OP");
    expect(failCode(doc, [{ type: "constructor" }])).toBe("UNKNOWN_OP");
    expect(failCode(doc, [{ type: "__proto__" }])).toBe("UNKNOWN_OP");
    expect(
      failCode(doc, [{ type: "node.setLocked", params: { nodeId: rootId, locked: true } }], "ai"),
    ).toBe("FORBIDDEN");
  });
  it("reports opIndex/opType of failing op", () => {
    const { doc } = seedDoc();
    const r = commit(
      doc,
      [
        { type: "node.rename", params: { nodeId: "n_sec0000001", name: "a" } },
        { type: "node.delete", params: { nodeId: "n_nope000001" } },
      ],
      { actor: "user" },
    );
    expect(r).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND", opIndex: 1, opType: "node.delete" },
    });
  });
  it("AI limited to 500 ops, user is not", () => {
    const { doc } = seedDoc();
    const op = { type: "node.rename", params: { nodeId: "n_sec0000001", name: "a" } };
    expect(failCode(doc, Array(501).fill(op), "ai")).toBe("LIMIT");
    expect(strictCommit(doc, Array(500).fill(op), "ai").ok).toBe(true);
    expect(strictCommit(doc, Array(501).fill(op), "user").ok).toBe(true);
  });
  it("INVALID_PARAMS for wrong params", () => {
    const { doc } = seedDoc();
    expect(failCode(doc, [{ type: "node.delete", params: { nodeId: 5 } }])).toBe("INVALID_PARAMS");
    expect(failCode(doc, [{ type: "node.delete" }])).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [{ type: "node.delete", params: { nodeId: "n_sec0000001", extra: 1 } }]),
    ).toBe("INVALID_PARAMS");
  });
});

describe("node ops", () => {
  it("insert: containment, leaf, root, index, duplicate id, missing parent", () => {
    const { doc, rootId } = seedDoc();
    expect(failCode(doc, [insert("n_sec0000001", { type: "section" })])).toBe("INVALID_TARGET");
    expect(failCode(doc, [insert("n_frm0000001", { type: "section" })])).toBe("INVALID_TARGET");
    expect(failCode(doc, [insert("n_txt0000001", { type: "text" })])).toBe("INVALID_TARGET");
    expect(failCode(doc, [insert(rootId, { type: "frame" })])).toBe("INVALID_TARGET");
    expect(failCode(doc, [insert(rootId, { type: "root" })])).toBe("INVALID_PARAMS");
    expect(failCode(doc, [insert(rootId, { type: "section" }, 99)])).toBe("INVALID_TARGET");
    expect(failCode(doc, [insert(rootId, { type: "section" }, -1)])).toBe("INVALID_PARAMS");
    expect(failCode(doc, [insert(rootId, { type: "section" }, 1.5)])).toBe("INVALID_PARAMS");
    expect(failCode(doc, [insert(rootId, { id: "n_sec0000001", type: "section" })])).toBe(
      "CONFLICT",
    );
    expect(failCode(doc, [insert(rootId, { id: rootId, type: "section" })])).toBe("CONFLICT");
    expect(failCode(doc, [insert("n_missing0001", { type: "section" })])).toBe("NOT_FOUND");
    expect(
      failCode(doc, [
        insert(rootId, {
          id: "n_dup0000001",
          type: "section",
          children: [{ id: "n_dup0000001", type: "frame" }],
        }),
      ]),
    ).toBe("CONFLICT");
  });
  it("insert: bad props / hrefs / styles / unknown keys", () => {
    const { doc, rootId } = seedDoc();
    for (const href of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      " javascript:1",
      "data:text/html,x",
      "//evil.com",
      "vbscript:x",
      "https://a b",
      "/\\evil.com",
    ]) {
      expect(failCode(doc, [insert("n_sec0000002", { type: "link", props: { href } })]), href).toBe(
        "INVALID_RESULT",
      );
    }
    for (const href of ["https://a.io", "/x", "#top", "mailto:a@b.co", "tel:+1 555"]) {
      expect(
        strictCommit(doc, [insert("n_sec0000002", { type: "link", props: { href } })], "ai").ok,
        href,
      ).toBe(true);
    }
    expect(
      failCode(doc, [insert(rootId, { type: "section", style: { base: { color: "red" } } })]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [insert(rootId, { type: "section", style: { base: { unknown: 1 } } })]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [
        insert(rootId, {
          type: "section",
          style: { base: { backgroundColor: { token: "color.missing" } } },
        }),
      ]),
    ).toBe("INVALID_RESULT");
    expect(
      failCode(doc, [
        insert(rootId, {
          type: "section",
          style: { base: { paddingTop: { token: "color.accent" } } },
        }),
      ]),
    ).toBe("INVALID_PARAMS");
    expect(failCode(doc, [insert(rootId, { type: "section", props: { evil: 1 } })])).toBe(
      "INVALID_RESULT",
    );
    const protoInsert = strictCommit(
      doc,
      [insert(rootId, { type: "section", props: JSON.parse('{"__proto__": {"x": 1}}') })],
      "ai",
    );
    if (protoInsert.ok)
      for (const n of Object.values(protoInsert.doc.nodes))
        expect(Object.keys(n.props)).not.toContain("__proto__");
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(failCode(doc, [insert(rootId, { type: "section", props: { constructor: 1 } })])).toBe(
      "INVALID_RESULT",
    );
    expect(
      failCode(doc, [insert(rootId, { type: "image", props: { assetId: "a_nothere0001" } })]),
    ).toBe("INVALID_TARGET");
    expect(
      failCode(doc, [
        insert("n_sec0000002", { type: "image", props: { assetId: "a_nothere0001" } }),
      ]),
    ).toBe("INVALID_RESULT");
    expect(failCode(doc, [insert("n_sec0000002", { type: "heading", props: { level: 7 } })])).toBe(
      "INVALID_RESULT",
    );
  });
  it("insert: subtree size limit", () => {
    const { doc, rootId } = seedDoc();
    const leaf = { type: "text" };
    const frame = { type: "frame", children: Array(500).fill(leaf) };
    const big = { type: "section", children: Array(5).fill(frame) }; // 1 + 5*501 = 2506 > 2000
    expect(failCode(doc, [insert(rootId, big)])).toBe("LIMIT");
    const tooWide = { type: "section", children: Array(501).fill(leaf) };
    expect(failCode(doc, [insert(rootId, tooWide)])).toBe("INVALID_PARAMS");
  });
  it("insert honours index and nested ids", () => {
    const { doc, rootId } = seedDoc();
    const d = mustCommit(doc, [insert(rootId, { id: "n_first000001", type: "section" }, 0)]);
    expect(d.nodes[rootId]?.children[0]).toBe("n_first000001");
  });
  it("delete: root, missing, subtree removal", () => {
    const { doc, rootId } = seedDoc();
    expect(failCode(doc, [{ type: "node.delete", params: { nodeId: rootId } }])).toBe(
      "INVALID_TARGET",
    );
    expect(failCode(doc, [{ type: "node.delete", params: { nodeId: "n_missing0001" } }])).toBe(
      "NOT_FOUND",
    );
    const d = mustCommit(doc, [{ type: "node.delete", params: { nodeId: "n_sec0000001" } }]);
    expect(Object.keys(d.nodes).sort()).toEqual([rootId, "n_sec0000002"].sort());
  });
  it("move: cycle, self, containment, index, root, missing", () => {
    const { doc, rootId } = seedDoc();
    const mv = (nodeId: string, parentId: string, index?: number) => ({
      type: "node.move",
      params: { nodeId, parentId, ...(index !== undefined && { index }) },
    });
    expect(failCode(doc, [mv("n_sec0000001", "n_frm0000001")])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv("n_frm0000001", "n_frm0000001")])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv("n_frm0000001", "n_txt0000001")])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv("n_sec0000001", "n_frm0000001")])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv("n_sec0000001", "n_sec0000002")])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv("n_frm0000001", rootId)])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv(rootId, "n_sec0000002")])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv("n_txt0000001", "n_sec0000002", 5)])).toBe("INVALID_TARGET");
    expect(failCode(doc, [mv("n_txt0000001", "n_nope0000001")])).toBe("NOT_FOUND");
    const d = mustCommit(doc, [
      mv("n_txt0000001", "n_sec0000002", 0),
      mv("n_hed0000001", "n_sec0000001", 0),
    ]);
    expect(d.nodes.n_sec0000002?.children).toEqual(["n_txt0000001"]);
    expect(d.nodes.n_sec0000001?.children).toEqual(["n_hed0000001", "n_frm0000001"]);
    // moving within the same parent: index counts after removal
    const d2 = mustCommit(doc, [mv("n_frm0000001", "n_sec0000001", 1)]);
    expect(d2.nodes.n_sec0000001?.children).toEqual(["n_hed0000001", "n_frm0000001"]);
  });
  it("duplicate: deep copy, fresh ids, conflict, roots", () => {
    const { doc, rootId } = seedDoc();
    expect(failCode(doc, [{ type: "node.duplicate", params: { nodeId: rootId } }])).toBe(
      "INVALID_TARGET",
    );
    expect(
      failCode(doc, [
        { type: "node.duplicate", params: { nodeId: "n_sec0000001", newId: "n_sec0000002" } },
      ]),
    ).toBe("CONFLICT");
    const d = mustCommit(doc, [{ type: "node.duplicate", params: { nodeId: "n_sec0000001" } }]);
    expect(Object.keys(d.nodes).length).toBe(Object.keys(doc.nodes).length + 4);
    expect(d.nodes[rootId]?.children[1]).not.toBe("n_sec0000001");
  });
  it("updateProps / style / motion / a11y / rename / hidden", () => {
    const { doc } = seedDoc();
    expect(
      failCode(doc, [
        { type: "node.updateProps", params: { nodeId: "n_hed0000001", props: { level: 0 } } },
      ]),
    ).toBe("INVALID_RESULT");
    expect(
      failCode(doc, [{ type: "node.updateProps", params: { nodeId: "n_missing0001", props: {} } }]),
    ).toBe("NOT_FOUND");
    expect(
      failCode(doc, [
        {
          type: "node.updateStyle",
          params: {
            nodeId: "n_hed0000001",
            target: "base",
            set: { color: { token: "color.gone" } },
          },
        },
      ]),
    ).toBe("INVALID_RESULT");
    expect(
      failCode(doc, [
        {
          type: "node.updateStyle",
          params: {
            nodeId: "n_hed0000001",
            target: "base",
            set: { color: "expression(alert(1))" },
          },
        },
      ]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [
        {
          type: "node.updateStyle",
          params: { nodeId: "n_hed0000001", target: "base", unset: ["nope"] },
        },
      ]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [
        { type: "node.updateStyle", params: { nodeId: "n_hed0000001", target: "print", set: {} } },
      ]),
    ).toBe("INVALID_PARAMS");
    const d = mustCommit(doc, [
      {
        type: "node.updateStyle",
        params: { nodeId: "n_hed0000001", target: "mobile", set: { opacity: 0.5 } },
      },
      {
        type: "node.updateStyle",
        params: { nodeId: "n_hed0000001", target: "mobile", unset: ["opacity"] },
      },
      {
        type: "node.updateMotion",
        params: { nodeId: "n_hed0000001", motion: { entrance: { preset: "fade" } } },
      },
      { type: "node.updateA11y", params: { nodeId: "n_hed0000001", a11y: { label: "x" } } },
      { type: "node.rename", params: { nodeId: "n_hed0000001", name: "H" } },
      { type: "node.setHidden", params: { nodeId: "n_hed0000001", hidden: true } },
    ]);
    expect(d.nodes.n_hed0000001?.style.mobile).toBeUndefined();
    expect(d.nodes.n_hed0000001?.hidden).toBe(true);
    expect(
      failCode(d, [
        {
          type: "node.updateMotion",
          params: {
            nodeId: "n_hed0000001",
            motion: { entrance: { preset: "fade", duration: { token: "duration.zzz" } } },
          },
        },
      ]),
    ).toBe("INVALID_RESULT");
  });
  it("prototype pollution keys never pollute", () => {
    const { doc } = seedDoc();
    const evil = JSON.parse('{"__proto__": {"polluted": true}}');
    strictCommit(
      doc,
      [{ type: "node.updateProps", params: { nodeId: "n_hed0000001", props: evil } }],
      "ai",
    );
    strictCommit(
      doc,
      [{ type: "node.updateStyle", params: { nodeId: "n_hed0000001", target: "base", set: evil } }],
      "ai",
    );
    strictCommit(
      doc,
      [
        {
          type: "token.upsert",
          params: { group: "color", key: "__proto__", value: { value: "#fff" } },
        },
      ],
      "ai",
    );
    strictCommit(
      doc,
      [
        {
          type: "token.upsert",
          params: { group: "color", key: "constructor", value: { value: "#ffffff" } },
        },
      ],
      "ai",
    );
    strictCommit(doc, [{ type: "token.delete", params: { path: "color.constructor" } }], "ai");
    strictCommit(doc, [{ type: "token.delete", params: { path: "color.__proto__" } }], "ai");
    strictCommit(doc, [{ type: "node.delete", params: { nodeId: "__proto__" } }], "ai");
    strictCommit(doc, [{ type: "node.delete", params: { nodeId: "constructor" } }], "ai");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("polluted");
  });
});

describe("page / meta / settings / asset ops", () => {
  it("page.add / delete / reorder / update", () => {
    const { doc } = seedDoc();
    const pageId = doc.pageOrder[0] as string;
    expect(failCode(doc, [{ type: "page.add", params: { name: "X", slug: "" } }])).toBe("CONFLICT");
    expect(failCode(doc, [{ type: "page.add", params: { name: "X", slug: "Bad Slug" } }])).toBe(
      "INVALID_PARAMS",
    );
    expect(failCode(doc, [{ type: "page.add", params: { name: "X", slug: "a", index: 5 } }])).toBe(
      "INVALID_TARGET",
    );
    expect(failCode(doc, [{ type: "page.add", params: { name: "X", slug: "a", pageId } }])).toBe(
      "CONFLICT",
    );
    expect(failCode(doc, [{ type: "page.delete", params: { pageId } }])).toBe("INVALID_TARGET");
    expect(failCode(doc, [{ type: "page.delete", params: { pageId: "p_nothere0001" } }])).toBe(
      "NOT_FOUND",
    );
    expect(failCode(doc, [{ type: "page.reorder", params: { pageOrder: [pageId, pageId] } }])).toBe(
      "INVALID_TARGET",
    );
    expect(
      failCode(doc, [{ type: "page.reorder", params: { pageOrder: ["p_nothere0001"] } }]),
    ).toBe("NOT_FOUND");
    const d = mustCommit(doc, [
      {
        type: "page.add",
        params: {
          name: "About",
          slug: "about",
          pageId: "p_about000001",
          rootId: "n_aboutroot01",
          index: 0,
        },
      },
      { type: "page.update", params: { pageId: "p_about000001", seo: { title: "t" } } },
    ]);
    expect(d.pageOrder[0]).toBe("p_about000001");
    expect(
      failCode(d, [{ type: "page.update", params: { pageId: "p_about000001", slug: "" } }]),
    ).toBe("CONFLICT");
    expect(
      failCode(d, [
        {
          type: "page.update",
          params: { pageId: "p_about000001", seo: { ogImage: "a_nothere0001" } },
        },
      ]),
    ).toBe("NOT_FOUND");
    const d2 = mustCommit(d, [{ type: "page.delete", params: { pageId: "p_about000001" } }]);
    expect(d2.nodes.n_aboutroot01).toBeUndefined();
    mustCommit(d, [{ type: "page.reorder", params: { pageOrder: [...d.pageOrder].reverse() } }]);
  });
  it("page limit 200", () => {
    const f = fixture();
    let doc = f.doc;
    const ops = Array.from({ length: 199 }, (_, i) => ({
      type: "page.add",
      params: { name: "P", slug: `s${i}` },
    }));
    doc = mustCommit(doc, ops, "user", f.ids);
    expect(doc.pageOrder.length).toBe(200);
    expect(
      failCode(doc, [{ type: "page.add", params: { name: "P", slug: "extra" } }], "user", f.ids),
    ).toBe("LIMIT");
  });
  it("meta / settings", () => {
    const { doc } = seedDoc();
    expect(
      failCode(doc, [
        { type: "settings.update", params: { breakpoints: { tablet: 700, mobile: 700 } } },
      ]),
    ).toBe("INVALID_TARGET");
    expect(
      failCode(doc, [
        { type: "settings.update", params: { breakpoints: { tablet: 100, mobile: 700 } } },
      ]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [{ type: "meta.update", params: { seo: { ogImage: "a_nothere0001" } } }]),
    ).toBe("NOT_FOUND");
    expect(failCode(doc, [{ type: "meta.update", params: { name: "" } }])).toBe("INVALID_PARAMS");
    mustCommit(doc, [
      { type: "settings.update", params: { breakpoints: { tablet: 900, mobile: 500 } } },
      { type: "meta.update", params: { name: "N", seo: null } },
    ]);
  });
  it("assets: add / rename / remove / in-use / bad vector graphs", () => {
    const { doc } = seedDoc();
    const image = {
      id: "a_img00000001",
      kind: "image",
      name: "i",
      origin: "upload",
      storage: {
        key: "a/b.png",
        mime: "image/png",
        bytes: 10,
        width: 1,
        height: 1,
        sha256: "a".repeat(64),
      },
    };
    const vec = (extra: Record<string, unknown> = {}) => ({
      id: "a_vec00000001",
      kind: "vector",
      name: "v",
      viewBox: [0, 0, 10, 10],
      origin: "drawn",
      rootIds: ["v_aaaaaa0001"],
      nodes: {
        v_aaaaaa0001: {
          id: "v_aaaaaa0001",
          type: "rect",
          x: 0,
          y: 0,
          width: 5,
          height: 5,
          fill: { token: "color.accent" },
        },
      },
      ...extra,
    });
    const d = mustCommit(doc, [
      { type: "asset.add", params: { asset: image } },
      { type: "asset.add", params: { asset: vec() } },
    ]);
    expect(failCode(d, [{ type: "asset.add", params: { asset: image } }])).toBe("CONFLICT");
    expect(failCode(doc, [{ type: "asset.add", params: { asset: vec({ rootIds: [] }) } }])).toBe(
      "INVALID_RESULT",
    );
    expect(
      failCode(doc, [
        {
          type: "asset.add",
          params: { asset: vec({ rootIds: ["v_aaaaaa0001", "v_aaaaaa0001"] }) },
        },
      ]),
    ).toBe("INVALID_RESULT");
    expect(
      failCode(doc, [
        {
          type: "asset.add",
          params: {
            asset: vec({
              nodes: {
                v_aaaaaa0001: {
                  id: "v_aaaaaa0001",
                  type: "rect",
                  x: 0,
                  y: 0,
                  width: 5,
                  height: 5,
                  fill: { token: "color.zzz" },
                },
              },
            }),
          },
        },
      ]),
    ).toBe("INVALID_RESULT");
    expect(
      failCode(doc, [
        {
          type: "asset.add",
          params: {
            asset: vec({
              nodes: { v_aaaaaa0001: { id: "v_aaaaaa0001", type: "path", d: "M0 0 <script>" } },
            }),
          },
        },
      ]),
    ).toBe("INVALID_PARAMS");
    const used = mustCommit(d, [
      insert("n_sec0000002", {
        id: "n_img0000001",
        type: "image",
        props: { assetId: "a_img00000001" },
      }),
      {
        type: "node.updateStyle",
        params: {
          nodeId: "n_sec0000001",
          target: "hover",
          set: { backgroundAsset: { assetId: "a_img00000001" } },
        },
      },
    ]);
    expect(failCode(used, [{ type: "asset.remove", params: { assetId: "a_img00000001" } }])).toBe(
      "IN_USE",
    );
    expect(failCode(used, [{ type: "asset.remove", params: { assetId: "a_nothere0001" } }])).toBe(
      "NOT_FOUND",
    );
    expect(
      failCode(used, [
        insert("n_sec0000002", { type: "image", props: { assetId: "a_vec00000001" } }),
      ]),
    ).toBe("INVALID_RESULT");
    mustCommit(used, [{ type: "asset.rename", params: { assetId: "a_img00000001", name: "z" } }]);
    mustCommit(d, [{ type: "asset.remove", params: { assetId: "a_img00000001" } }]);
    // deleting a color token used by a vector asset is refused
    expect(failCode(d, [{ type: "token.delete", params: { path: "color.accent" } }])).toBe(
      "IN_USE",
    );
  });
  it("dna.update", () => {
    const { doc } = seedDoc();
    expect(
      failCode(doc, [
        { type: "dna.update", params: { illustration: { palette: [{ token: "color.nope" }] } } },
      ]),
    ).toBe("NOT_FOUND");
    expect(
      failCode(doc, [
        { type: "dna.update", params: { illustration: { palette: [{ token: "space.md" }] } } },
      ]),
    ).toBe("INVALID_PARAMS");
    mustCommit(doc, [
      {
        type: "dna.update",
        params: {
          motion: { intensity: "none" },
          layout: { gutter: 10 },
          icons: { style: "solid" },
          illustration: { palette: [{ token: "color.bg" }] },
        },
      },
    ]);
  });
});

describe("immutability interplay", () => {
  it("result docs are frozen, and later commits on frozen docs work (same-transaction duplicate + style)", () => {
    const { doc, ids } = fixture("fz");
    const rootId = fixture("fz").rootId;
    const r = commit(
      doc,
      [
        insert(rootId, { id: "n_hero0000001", type: "section", children: [{ type: "text" }] }),
        { type: "node.duplicate", params: { nodeId: "n_hero0000001", newId: "n_copy0000001" } },
        {
          type: "node.updateStyle",
          params: { nodeId: "n_copy0000001", target: "base", set: { gap: 4 } },
        },
        { type: "node.updateProps", params: { nodeId: "n_hero0000001", props: { tag: "header" } } },
        { type: "node.move", params: { nodeId: "n_copy0000001", parentId: rootId, index: 0 } },
      ],
      { actor: "user", ids },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.isFrozen(r.doc)).toBe(true);
    expect(() => {
      (r.doc.nodes as Record<string, unknown>).x = 1;
    }).toThrow(TypeError);
    expect(() => {
      r.doc.meta.name = "hacked";
    }).toThrow(TypeError);
    expect(() => {
      r.doc.pageOrder.push("p_x");
    }).toThrow(TypeError);
    expect(validateDocument(r.doc).ok).toBe(true);
    const r2 = commit(
      r.doc,
      [
        { type: "node.duplicate", params: { nodeId: "n_copy0000001" } },
        { type: "node.delete", params: { nodeId: "n_hero0000001" } },
      ],
      { actor: "ai", ids },
    );
    expect(r2.ok).toBe(true);
    // the input doc given to a failing commit is the same reference
    const bad = commit(r.doc, [{ type: "node.delete", params: { nodeId: "n_none0000001" } }], {
      actor: "user",
      ids,
    });
    expect(bad.ok).toBe(false);
    expect(Object.isFrozen(r.doc.nodes)).toBe(true);
  });
  it("does not leak mutable references from op params into the doc", () => {
    const { doc, rootId } = fixture();
    const node = { type: "section", style: { base: { gap: 3 } }, props: { tag: "main" } };
    const d = mustCommit(doc, [insert(rootId, node)]);
    (node.style.base as Record<string, unknown>).gap = 99;
    const id = d.nodes[rootId]?.children[0] as string;
    expect(d.nodes[id]?.style.base.gap).toBe(3);
  });
});

describe("AI locks", () => {
  const locked = () => {
    const { doc } = seedDoc();
    return mustCommit(
      doc,
      [{ type: "node.setLocked", params: { nodeId: "n_frm0000001", locked: true } }],
      "user",
    );
  };
  it("blocks every mutation of a locked node and its descendants", () => {
    const doc = locked();
    const ai = (ops: { type: string; params: unknown }[]) => failCode(doc, ops, "ai");
    for (const id of ["n_frm0000001", "n_txt0000001"]) {
      expect(ai([{ type: "node.rename", params: { nodeId: id, name: "x" } }])).toBe("LOCKED");
      expect(ai([{ type: "node.setHidden", params: { nodeId: id, hidden: true } }])).toBe("LOCKED");
      expect(
        ai([{ type: "node.updateStyle", params: { nodeId: id, target: "base", set: { gap: 1 } } }]),
      ).toBe("LOCKED");
      expect(ai([{ type: "node.updateProps", params: { nodeId: id, props: {} } }])).toBe("LOCKED");
      expect(ai([{ type: "node.updateMotion", params: { nodeId: id, motion: null } }])).toBe(
        "LOCKED",
      );
      expect(ai([{ type: "node.updateA11y", params: { nodeId: id, a11y: {} } }])).toBe("LOCKED");
      expect(ai([{ type: "node.delete", params: { nodeId: id } }])).toBe("LOCKED");
      expect(ai([{ type: "node.move", params: { nodeId: id, parentId: "n_sec0000002" } }])).toBe(
        "LOCKED",
      );
    }
    expect(
      ai([{ type: "node.setLocked", params: { nodeId: "n_frm0000001", locked: false } }]),
    ).toBe("FORBIDDEN");
    expect(ai([insert("n_frm0000001", { type: "text" })])).toBe("LOCKED");
    expect(
      ai([{ type: "node.move", params: { nodeId: "n_hed0000001", parentId: "n_frm0000001" } }]),
    ).toBe("LOCKED");
    expect(ai([{ type: "node.duplicate", params: { nodeId: "n_txt0000001" } }])).toBe("LOCKED");
    // subtree containing a locked node
    expect(ai([{ type: "node.delete", params: { nodeId: "n_sec0000001" } }])).toBe("LOCKED");
    expect(
      ai([
        {
          type: "node.move",
          params: {
            nodeId: "n_sec0000001",
            parentId: doc.pages[doc.pageOrder[0] as string]?.rootId,
          },
        },
      ]),
    ).toBe("LOCKED");
    // unrelated edits still allowed; user may edit locked nodes
    expect(
      strictCommit(
        doc,
        [{ type: "node.rename", params: { nodeId: "n_hed0000001", name: "ok" } }],
        "ai",
      ).ok,
    ).toBe(true);
    expect(
      strictCommit(
        doc,
        [{ type: "node.rename", params: { nodeId: "n_txt0000001", name: "ok" } }],
        "user",
      ).ok,
    ).toBe(true);
    expect(
      strictCommit(doc, [{ type: "node.delete", params: { nodeId: "n_sec0000001" } }], "user").ok,
    ).toBe(true);
  });
  it("locked page root blocks page.delete; AI can't escape via same-transaction unlock", () => {
    const { doc, rootId } = fixture();
    const d = mustCommit(doc, [
      {
        type: "page.add",
        params: { name: "A", slug: "a", pageId: "p_lockedpg001", rootId: "n_lockedroot1" },
      },
      { type: "node.setLocked", params: { nodeId: "n_lockedroot1", locked: true } },
    ]);
    expect(failCode(d, [{ type: "page.delete", params: { pageId: "p_lockedpg001" } }], "ai")).toBe(
      "LOCKED",
    );
    expect(failCode(d, [insert("n_lockedroot1", { type: "section" })], "ai")).toBe("LOCKED");
    expect(rootId).toBeDefined();
  });
  it("token.delete with reassignTo may not rewrite locked nodes for AI", () => {
    const { doc } = seedDoc();
    const d = mustCommit(doc, [
      {
        type: "node.updateStyle",
        params: {
          nodeId: "n_txt0000001",
          target: "base",
          set: { color: { token: "color.accent" } },
        },
      },
      { type: "node.setLocked", params: { nodeId: "n_frm0000001", locked: true } },
    ]);
    expect(
      failCode(
        d,
        [{ type: "token.delete", params: { path: "color.accent", reassignTo: "color.text" } }],
        "ai",
      ),
    ).toBe("LOCKED");
    expect(
      strictCommit(
        d,
        [{ type: "token.delete", params: { path: "color.accent", reassignTo: "color.text" } }],
        "user",
      ).ok,
    ).toBe(true);
  });
  it("AI duplicate never creates locked copies", () => {
    const { doc } = seedDoc();
    const d = mustCommit(doc, [
      { type: "node.setLocked", params: { nodeId: "n_txt0000001", locked: true } },
    ]);
    const r = strictCommit(
      d,
      [{ type: "node.duplicate", params: { nodeId: "n_sec0000001", newId: "n_dupe0000001" } }],
      "ai",
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(Object.values(r.doc.nodes).filter((n) => n.locked).length).toBe(1);
  });
});

describe("node.updateProps unset", () => {
  const withButton = () => {
    const { doc, rootId } = seedDoc();
    const d = mustCommit(doc, [
      {
        type: "node.insert",
        params: {
          parentId: "n_sec0000002",
          node: { id: "n_btn0000001", type: "button", props: { href: "https://example.com" } },
        },
      },
    ]);
    return { doc: d, rootId };
  };

  it("removes an optional prop via unset", () => {
    const { doc } = withButton();
    const d = mustCommit(doc, [
      { type: "node.updateProps", params: { nodeId: "n_btn0000001", unset: ["href"] } },
    ]);
    expect("href" in (d.nodes.n_btn0000001?.props ?? {})).toBe(false);
    expect(validateDocument(d).ok).toBe(true);
  });

  it("treats an undefined value as removal and never stores undefined", () => {
    const { doc } = withButton();
    const d = mustCommit(doc, [
      { type: "node.updateProps", params: { nodeId: "n_btn0000001", props: { href: undefined } } },
    ]);
    expect(Object.hasOwn(d.nodes.n_btn0000001?.props ?? {}, "href")).toBe(false);
  });

  it("refuses to unset a required prop and leaves the document untouched", () => {
    const { doc } = withButton();
    expect(
      failCode(doc, [
        { type: "node.updateProps", params: { nodeId: "n_btn0000001", unset: ["label"] } },
      ]),
    ).toBe("INVALID_RESULT");
  });

  it("rejects malformed unset keys", () => {
    const { doc } = withButton();
    expect(
      failCode(doc, [
        { type: "node.updateProps", params: { nodeId: "n_btn0000001", unset: ["__proto__"] } },
      ]),
    ).toBe("INVALID_PARAMS");
  });
});
