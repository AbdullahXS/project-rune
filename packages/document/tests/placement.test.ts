import { describe, expect, it } from "vitest";
import {
  type Actor,
  commit,
  createComposition,
  createEffect,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  createTable,
  DEFAULT_FORM,
  type Layer,
  loadDocument,
  MAX_CHILDREN,
  MAX_FLOW_BOXES,
  type Operation,
  placeFor,
  placeProblem,
  placeType,
  type RuneDocument,
  sequentialIds,
} from "../src/index.ts";
import { fixture, insert, mustCommit, strictCommit } from "./helpers.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params });
const SECTION = "n_section001";
const FORM = "n_form000001";
const TABLE = "n_table00001";
const CONTENTS = "n_contents01";
const NEXT = "n_next000001";
const AFTER = "n_after00001";
const TEXT = "n_text000001";
const TEXT2 = "n_text000002";

/** A form, a table, a list of contents, a box the table runs on into, a frame and two texts. */
function start() {
  const { doc, rootId, ids } = fixture();
  const next = mustCommit(doc, [
    insert(rootId, {
      id: SECTION,
      type: "section",
      children: [
        { id: FORM, type: "frame", props: { form: DEFAULT_FORM } },
        { id: TABLE, type: "frame", props: { table: createTable([["A"], ["1"]], doc.dna) } },
        {
          id: CONTENTS,
          type: "frame",
          props: { contents: { levels: [{ style: { token: "text.h1" } }] } },
        },
        { id: NEXT, type: "frame" },
        { id: AFTER, type: "frame" },
        { id: TEXT, type: "text", props: { text: "One" } },
        { id: TEXT2, type: "text", props: { text: "Two" } },
      ],
    }),
    op("flow.link", { fromId: TABLE, toId: NEXT, flowId: "w_flow000001" }),
  ]);
  return { doc: next, rootId, ids };
}
const FULL = [
  [FORM, "A form holds nothing but its own fields"],
  [TABLE, "A table cannot hold other elements"],
  [CONTENTS, "A list of contents cannot hold other elements"],
  [NEXT, "A box that a table runs on into cannot hold other elements"],
] as const;

/** What is said when it is refused. Accepted work has to open again. */
function outcome(doc: RuneDocument, ops: Operation[], actor: Actor = "user"): string {
  const r = commit(doc, ops, { actor, ids: sequentialIds("zz") });
  if (!r.ok) return r.error.message;
  const loaded = loadDocument(JSON.parse(JSON.stringify(r.doc)));
  return loaded.ok ? "opens" : `damaged: ${loaded.issues?.[0]?.message}`;
}

describe("containers that hold only their own content", () => {
  it("refuse every element, from everybody, and say why", () => {
    const { doc } = start();
    for (const actor of ["user", "ai", "system"] as const) {
      for (const [id, why] of FULL) {
        expect(outcome(doc, [insert(id, { type: "text" })], actor)).toBe(why);
        const move = op("node.move", { nodeId: TEXT, parentId: id });
        expect(outcome(doc, [move], actor)).toBe(why);
      }
    }
  });

  it("can still be made, changed, copied, moved and taken away", () => {
    const { doc } = start();
    const ok = (...ops: Operation[]) => expect(outcome(doc, ops)).toBe("opens");
    const props = (nodeId: string, set: object, unset?: string[]) =>
      op("node.updateProps", { nodeId, props: set, ...(unset && { unset }) });
    ok(props(AFTER, { form: DEFAULT_FORM }));
    ok(props(FORM, { form: { ...DEFAULT_FORM, button: "Go" } }));
    ok(props(FORM, {}, ["form"]), insert(FORM, { type: "text" }));
    ok(props(CONTENTS, { contents: { levels: [{ style: { token: "text.h2" } }] } }));
    ok(op("table.set", { nodeId: TABLE, table: createTable([["A", "B"]], doc.dna) }));
    ok(op("node.duplicate", { nodeId: FORM }), op("node.duplicate", { nodeId: TABLE }));
    ok(op("node.move", { nodeId: FORM, parentId: AFTER }));
    ok(op("node.move", { nodeId: TABLE, parentId: SECTION, index: 6 }));
    ok(op("component.create", { nodeId: FORM, name: "Form" }));
    ok(op("flow.unlink", { nodeId: NEXT }), insert(NEXT, { type: "text" }));
  });

  it("cannot be made of an element that holds others, or of a linked box", () => {
    const { doc } = start();
    const set = (nodeId: string, props: object, unset: string[] = []) => [
      op("node.updateProps", { nodeId, props, unset }),
    ];
    const contents = { levels: [{ style: { token: "text.h1" } }] };
    const linked = "Unlink this box first";
    expect(outcome(doc, set(NEXT, { form: DEFAULT_FORM }))).toBe(linked);
    expect(outcome(doc, set(NEXT, { contents }))).toBe(linked);
    expect(outcome(doc, set(TABLE, {}, ["table"]))).toBe(linked);
    const holding = mustCommit(doc, [insert(AFTER, { type: "text" })]);
    expect(outcome(holding, set(AFTER, { form: DEFAULT_FORM }))).toMatch(/A form holds nothing/);
  });
});

describe("where something may go", () => {
  it("is in the container, else directly after the first one that is full", () => {
    const { doc, rootId } = start();
    const at = (parentId: string, index?: number) => ({
      parentId,
      ...(index !== undefined && { index }),
    });
    expect(placeFor(doc, ["text"], at(AFTER))).toEqual(at(AFTER));
    expect(placeFor(doc, ["text"], at(SECTION, 2))).toEqual(at(SECTION, 2));
    for (const [i, [id]] of FULL.entries()) {
      expect(placeFor(doc, ["text", "frame"], at(id))).toEqual(at(SECTION, i + 1));
    }
    expect(placeFor(doc, ["text"], at(TEXT))).toEqual(at(SECTION, 6));
    expect(placeFor(doc, ["section"], at(FORM))).toEqual(at(rootId, 1));
    expect(placeFor(doc, ["text"], at(rootId))).toBeNull();
    // Counted without what is moved, as node.move does.
    expect(placeFor(doc, ["text"], at(CONTENTS), [FORM])).toEqual(at(SECTION, 2));
    expect(placeProblem(doc, "n_missing0001", ["text"])).toBe("This element does not exist");
  });

  it("depends on what an instance shows", () => {
    const { doc, rootId } = start();
    const made = mustCommit(doc, [
      op("component.create", { nodeId: TEXT, name: "Words", componentId: "c_words00001" }),
      op("component.create", { nodeId: SECTION, name: "Part", componentId: "c_part000001" }),
    ]);
    const type = (componentId: string) =>
      placeType(made, { type: "instance", props: { componentId } });
    expect(placeProblem(made, rootId, [type("c_words00001")])).not.toBeNull();
    expect(placeProblem(made, rootId, [type("c_part000001")])).toBeNull();
    expect(placeProblem(made, AFTER, [type("c_words00001")])).toBeNull();
    expect(placeProblem(made, AFTER, [type("c_part000001")])).not.toBeNull();
  });
});

describe("what an operation accepts can be opened again", () => {
  it("keeps to the number of elements a container can have", () => {
    const { doc } = start();
    const more = (n: number) =>
      insert(AFTER, {
        type: "frame",
        children: Array.from({ length: n }, () => ({ type: "divider" })),
      });
    let full = mustCommit(
      doc,
      Array.from({ length: 4 }, () => more(499)),
    );
    const groups = full.nodes[AFTER]!.children;
    full = mustCommit(full, [
      ...groups.flatMap((id) =>
        full.nodes[id]!.children.map((nodeId) => op("node.move", { nodeId, parentId: AFTER })),
      ),
    ]);
    expect(full.nodes[AFTER]!.children).toHaveLength(MAX_CHILDREN);
    const why = `A container can hold ${MAX_CHILDREN} elements`;
    const [first, last] = [full.nodes[AFTER]!.children[0]!, full.nodes[AFTER]!.children.at(-1)!];
    expect(outcome(full, [insert(AFTER, { type: "text" })])).toBe(why);
    expect(outcome(full, [op("node.move", { nodeId: TEXT, parentId: AFTER })])).toBe(why);
    expect(outcome(full, [op("node.duplicate", { nodeId: last })])).toBe(why);
    // Changing the order adds nothing.
    expect(outcome(full, [op("node.move", { nodeId: first, parentId: AFTER })])).toBe("opens");
  }, 60_000);

  it("opens a very deep project", () => {
    const { doc } = start();
    let parentId = AFTER;
    const ops = Array.from({ length: 9500 }, (_, i) => {
      const id = `n_deep${String(i).padStart(6, "0")}`;
      const made = insert(parentId, { id, type: "frame" });
      parentId = id;
      return made;
    });
    expect(outcome(doc, ops)).toBe("opens");
  }, 60_000);

  it("takes boxes out of their links when they move into a component", () => {
    const { doc } = start();
    const made = mustCommit(doc, [
      op("component.create", { nodeId: AFTER, name: "Part" }),
      op("flow.link", { fromId: TEXT, toId: TEXT2, flowId: "w_flow000002" }),
    ]);
    const r = strictCommit(made, [op("node.move", { nodeId: TEXT, parentId: AFTER })], "user");
    if (!r.ok) throw new Error(r.error.message);
    expect(r.doc.flows).not.toHaveProperty("w_flow000002");
    // The words stay where they were read.
    expect(r.doc.nodes[TEXT2]?.props).toMatchObject({ text: "One\nTwo" });
  });

  it("keeps to the limits of linked boxes", () => {
    const { doc } = start();
    const id = (i: number) => `n_box${String(i).padStart(7, "0")}`;
    const boxes = Array.from({ length: MAX_FLOW_BOXES }, (_, i) =>
      insert(AFTER, { id: id(i), type: "text", props: { text: "" } }),
    );
    const linked = mustCommit(doc, [
      ...boxes,
      ...boxes.slice(1).map((_, i) => op("flow.link", { fromId: id(i), toId: id(i + 1) })),
    ]);
    expect(outcome(linked, [op("flow.link", { fromId: TEXT, toId: id(0) })])).toMatch(/200 boxes/);
  });

  it("wants the file of a font that has one", () => {
    const { doc } = start();
    const font = { family: "Mine", source: "asset", weights: [400], fallback: "serif" };
    const set = (value: object) => [op("token.upsert", { group: "font", key: "mine", value })];
    expect(outcome(doc, set(font))).toBe("This font needs its file");
    expect(outcome(doc, set({ ...font, assetId: "a_missing001" }))).toMatch(/does not exist/);
  });
});

describe("a project that a release candidate damaged", () => {
  /** The document as it was stored: elements in places that take none. */
  const damaged = () => {
    const raw = JSON.parse(JSON.stringify(start().doc)) as RuneDocument;
    const put = (id: string, parentId: string, more: object = {}) => {
      raw.nodes[id] = {
        id,
        type: "text",
        parentId,
        children: [],
        props: { text: id },
        style: { base: {} },
        ...more,
      } as RuneDocument["nodes"][string];
      raw.nodes[parentId]?.children.push(id);
    };
    put("n_lost000001", FORM);
    put("n_lost000002", FORM);
    put("n_lost000003", CONTENTS);
    put("n_lost000004", NEXT);
    // A form in a table, with something in it.
    put("n_lost000005", TABLE, { type: "frame", props: { form: DEFAULT_FORM } });
    put("n_lost000006", "n_lost000005");
    return raw;
  };

  it("opens with every element directly after what it was put into", () => {
    const raw = damaged();
    const loaded = loadDocument(raw);
    if (!loaded.ok) throw new Error(loaded.issues?.[0]?.message);
    expect(loaded.doc.nodes[SECTION]?.children).toEqual([
      FORM,
      "n_lost000001",
      "n_lost000002",
      TABLE,
      "n_lost000005",
      "n_lost000006",
      CONTENTS,
      "n_lost000003",
      NEXT,
      "n_lost000004",
      AFTER,
      TEXT,
      TEXT2,
    ]);
    expect(Object.keys(loaded.doc.nodes)).toEqual(Object.keys(raw.nodes));
    expect(loaded.doc.flows).toEqual(raw.flows);
    // What is stored is left alone, and a sound project stays as it is.
    expect(raw).toEqual(damaged());
    const { doc } = start();
    const again = loadDocument(doc);
    expect(again.ok && again.doc).toEqual(doc);
  });

  it("is still refused, and never a crash, when more is wrong", () => {
    for (const nodes of [null, 4, [], { [FORM]: null }, { [FORM]: { type: "frame" } }]) {
      expect(loadDocument({ ...damaged(), nodes }).ok).toBe(false);
    }
    for (const parentId of [null, 7, "__proto__", FORM, "n_lost000001", "n_missing0001"]) {
      const raw = damaged();
      Object.assign(raw.nodes[FORM]!, { parentId });
      expect(loadDocument(raw).ok).toBe(false);
    }
    const raw = damaged();
    Object.assign(raw, { flows: { w_flow000001: { boxes: 3 }, w_flow000002: null } });
    expect(loadDocument(raw).ok).toBe(false);
  });
});

describe("a locked box", () => {
  it("stays as it is when the assistant changes a box it is linked with", () => {
    const { doc } = start();
    const linked = mustCommit(doc, [
      op("flow.link", { fromId: TEXT, toId: TEXT2 }),
      op("node.setLocked", { nodeId: TEXT2, locked: true }),
    ]);
    for (const change of [
      op("node.delete", { nodeId: TEXT }),
      op("flow.unlink", { nodeId: TEXT }),
      op("component.create", { nodeId: TEXT, name: "Words" }),
      op("node.updateStyle", { nodeId: TEXT, target: "base", set: { fontSize: 40 } }),
    ]) {
      expect(outcome(linked, [change], "ai")).toBe(`Node ${TEXT2} is locked`);
      expect(outcome(linked, [change])).toBe("opens");
    }
  });
});

describe("films and 3D scenes open again", () => {
  function film() {
    const { doc, ids } = start();
    const comp = createComposition({ ids, name: "Film" });
    const layer = createLayer(comp, "shape", { ids, name: "A" }) as Layer;
    const next = mustCommit(doc, [
      op("composition.add", { composition: comp }),
      op("layer.add", { compositionId: comp.id, layers: [layer] }),
    ]);
    return { doc: next, comp, layer, ids };
  }
  const set = (compositionId: string, layerId: string, path: string, value: unknown) =>
    op("layer.set", { compositionId, layerId, path, value });

  it("keeps a colour that a transition uses", () => {
    const { doc, comp, layer } = film();
    const color = { token: "color.accent" };
    const used = mustCommit(doc, [
      op("token.upsert", { group: "color", key: "dip", value: { value: "#112233" } }),
      set(comp.id, layer.id, "transitionIn", {
        kind: "dip",
        duration: 1,
        color: { token: "color.dip" },
      }),
    ]);
    expect(outcome(used, [op("token.delete", { path: "color.dip" })])).toMatch(/is used/);
    const reassigned = mustCommit(used, [
      op("token.delete", { path: "color.dip", reassignTo: color.token }),
    ]);
    expect(reassigned.compositions?.[comp.id]?.layers[layer.id]?.transitionIn).toMatchObject({
      color,
    });
  });

  it("keeps a colour look that an effect uses, and can swap it", () => {
    const { doc, comp, layer, ids } = film();
    const look = (id: string) => ({
      id,
      kind: "look",
      name: "Warm",
      origin: "upload",
      storage: { key: `local/${id}`, mime: "application/x-cube", bytes: 9, sha256: "a".repeat(64) },
    });
    const effect = createEffect("look", { lut: "a_look000001" }, ids);
    const used = mustCommit(doc, [
      op("asset.add", { asset: look("a_look000001") }),
      op("asset.add", { asset: look("a_look000002") }),
      set(comp.id, layer.id, "effects", [effect]),
    ]);
    expect(outcome(used, [op("asset.remove", { assetId: "a_look000001" })])).toMatch(/is used/);
    const swapped = mustCommit(used, [
      op("asset.swap", { assetId: "a_look000001", withId: "a_look000002" }),
    ]);
    expect(outcome(swapped, [op("asset.remove", { assetId: "a_look000001" })])).toBe("opens");
  });

  it("keeps a composition that a surface of a scene shows", () => {
    const { doc, comp } = film();
    const scene = createScene();
    const material = createMaterial("chrome");
    const box = createSceneObject("shape", { material: material.id });
    const shown = mustCommit(doc, [
      op("scene.add", { scene }),
      op("object.add", { sceneId: scene.id, materials: [material], objects: [box] }),
      op("material.set", {
        sceneId: scene.id,
        materialId: material.id,
        path: "maps.color",
        value: { source: { kind: "comp", compId: comp.id, offset: 0 } },
      }),
    ]);
    expect(outcome(shown, [op("composition.remove", { compositionId: comp.id })])).toBe(
      `It is used in "${scene.name}"`,
    );
  });

  it("keeps to the number of layers and objects", () => {
    const { doc, comp, ids } = film();
    const layers = (n: number) =>
      Array.from({ length: n }, () => createLayer(comp, "null", { ids }));
    const add = (n: number) => op("layer.add", { compositionId: comp.id, layers: layers(n) });
    const full = mustCommit(doc, [...Array.from({ length: 4 }, () => add(1000)), add(999)]);
    expect(outcome(full, [add(1)])).toBe("A composition can have 5000 layers");

    const scene = createScene();
    const put = (n: number) =>
      op("object.add", {
        sceneId: scene.id,
        objects: Array.from({ length: n }, () => createSceneObject("group")),
      });
    const crowded = mustCommit(doc, [
      op("scene.add", { scene }),
      ...Array.from({ length: 5 }, () => put(1000)),
    ]);
    expect(outcome(crowded, [put(1)])).toBe("A scene can have 5000 objects");
  }, 60_000);

  it("brings back films and scenes with an earlier version of everything", () => {
    const { doc: then, comp, layer } = film();
    const asset = {
      id: "a_photo00001",
      kind: "image",
      name: "Photo",
      origin: "upload",
      storage: {
        key: "local/photo",
        mime: "image/png",
        bytes: 9,
        width: 10,
        height: 10,
        sha256: "a".repeat(64),
      },
    };
    const picture = createLayer(comp, "image", { props: { assetId: asset.id } });
    const now = mustCommit(then, [
      op("asset.add", { asset }),
      op("layer.add", { compositionId: comp.id, layers: [picture] }),
      op("scene.add", { scene: createScene() }),
      set(comp.id, layer.id, "name", "Renamed"),
    ]);
    const back = mustCommit(now, [op("version.restore", { document: then })]);
    expect(back.compositions).toEqual(then.compositions);
    expect(back.scenes).toBeUndefined();
  });
});
