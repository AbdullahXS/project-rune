/** The parts of a design that are more than elements: languages, variants, films, scenes, tables. */
import { describe, expect, it } from "vitest";
import {
  createTable,
  mergeDocuments,
  type Operation,
  type RuneDocument,
  type RuneNode,
  sequentialIds,
  textOf,
  validateDocument,
} from "../src/index.ts";
import { mergeText } from "../src/merge-text.ts";
import { insert, mustCommit } from "./helpers.ts";
import { betaProject, ID, op } from "./helpers-beta.ts";

const TABLE = "n_table0001";
const TEXT = "n_text00001";
const BOX = "n_box000001";
const [LIGHT, DARK, THEME] = ["i_light0001", "i_dark00001", "g_theme0001"];
const MATERIAL = "r_mat00001";
const material = {
  id: MATERIAL,
  name: "Matt",
  color: { v: "#ffffff" },
  metalness: { v: 0 },
  roughness: { v: 1 },
};
const object = (id: string, extra = {}) => ({
  id,
  type: "shape",
  name: id,
  shape: "box",
  position: { v: [0, 0, 0] },
  rotation: { v: [0, 0, 0] },
  scale: { v: [1, 1, 1] },
  size: { v: [1, 1, 1] },
  material: MATERIAL,
  ...extra,
});
const layer = (id: string) => ({
  id,
  type: "null",
  name: id,
  start: 0,
  end: 5,
  blend: "normal",
  masks: [],
  effects: [],
  transform: {
    anchor: { v: [0, 0] },
    position: { v: [0, 0] },
    scale: { v: [1, 1] },
    rotation: { v: 0 },
    opacity: { v: 1 },
  },
  props: {},
});

const project = betaProject();
const start = mustCommit(project, [
  insert(ID.section, {
    id: TABLE,
    type: "frame",
    props: {
      table: createTable(
        [
          ["A", "B"],
          ["1", "2"],
        ],
        project.dna,
      ),
    },
  }),
  insert(ID.section, { id: TEXT, type: "text", props: { text: "one two three" } }),
  insert(ID.section, { id: BOX, type: "frame" }),
  op("material.add", { sceneId: ID.scene, material }),
  op("object.add", { sceneId: ID.scene, objects: [object("o_box00001")] }),
  op("layer.add", { compositionId: ID.comp, layers: [layer("l_null00001"), layer("l_null00002")] }),
  op("modeGroup.add", {
    groupId: THEME,
    name: "Theme",
    modes: [
      { id: LIGHT, name: "Light" },
      { id: DARK, name: "Dark" },
    ],
  }),
  op("variable.add", { id: "y_open00001", name: "Open", value: false }),
  op("componentSet.addProperty", {
    setId: ID.set,
    propertyId: "q_size00001",
    name: "Size",
    kind: "choice",
    options: ["S", "L"],
  }),
]);

let people = 0;
/** Two people never make the same id. */
const edit = (...ops: Operation[]) =>
  mustCommit(start, ops, "user", sequentialIds(`e${String(++people).padStart(2, "0")}`));
type Role = "admin" | "creator";
/** Merged in both directions: whoever saves first, the outcome must hold. */
function both(
  a: RuneDocument,
  b: RuneDocument,
  check: (doc: RuneDocument, kinds: string[]) => void,
) {
  for (const [theirs, mine] of [
    [a, b],
    [b, a],
  ] as const) {
    const r = mergeDocuments(start, theirs, mine);
    if (!r.ok) throw new Error(r.message);
    const valid = validateDocument(r.doc);
    expect(valid.ok ? [] : valid.issues).toEqual([]);
    check(
      r.doc,
      r.clashes.map((c) => c.kind),
    );
  }
}
const translate = (lang: string, nodeId: string, text: string) =>
  op("language.translate", { lang, texts: { [nodeId]: { words: { text } } } });
describe("two people, one design", () => {
  it("each adds a language with its words", () => {
    both(
      edit(op("language.set", { lang: "fr" }), translate("fr", ID.title, "Ouvert")),
      edit(op("language.set", { lang: "es" }), translate("es", ID.title, "Abierto")),
      (doc) => {
        expect(JSON.stringify(doc)).toContain("Ouvert");
        expect(JSON.stringify(doc)).toContain("Abierto");
      },
    );
  });

  it("one removes a language in which the other writes: it stays, with the words", () => {
    both(
      edit(op("language.remove", { lang: "de" })),
      edit(translate("de", TEXT, "eins")),
      (doc, kinds) => {
        expect(JSON.stringify(doc)).toContain("eins");
        expect(kinds).toContain("kept");
      },
    );
  });

  it("each adds a variant of the same component", () => {
    const variant = (componentId: string, size: string) =>
      op("componentSet.addVariant", {
        fromId: ID.component,
        componentId,
        values: { q_size00001: size },
      });
    both(edit(variant("c_card00003", "M")), edit(variant("c_card00004", "XL")), (doc) => {
      const listed = JSON.stringify(doc.componentSets?.[ID.set]);
      expect(listed).toContain("c_card00003");
      expect(listed).toContain("c_card00004");
    });
  });

  it("one deletes a layer or an object that the other changes: it stays", () => {
    both(
      edit(op("layer.remove", { compositionId: ID.comp, layerIds: ["l_null00001"] })),
      edit(
        op("layer.set", {
          compositionId: ID.comp,
          layerId: "l_null00001",
          path: "start",
          value: 2,
        }),
      ),
      (doc, kinds) => {
        expect(doc.compositions?.[ID.comp]?.layers.l_null00001?.start).toBe(2);
        expect(kinds).toContain("kept");
      },
    );
    both(
      edit(op("object.remove", { sceneId: ID.scene, objectIds: ["o_box00001"] })),
      edit(
        op("object.set", {
          sceneId: ID.scene,
          objectId: "o_box00001",
          path: "name",
          value: "Lamp",
        }),
      ),
      (doc) => expect(doc.scenes?.[ID.scene]?.objects.o_box00001?.name).toBe("Lamp"),
    );
  });

  it("one deletes a mode, a material or a variable that the other begins to use", () => {
    both(
      edit(op("modeGroup.remove", { groupId: THEME })),
      edit(op("node.setMode", { nodeId: ID.section, groupId: THEME, modeId: DARK })),
      (doc) => expect(JSON.stringify(doc.nodes[ID.section])).toContain(DARK),
    );
    both(
      edit(op("variable.delete", { id: "y_open00001" })),
      edit(
        op("node.setInteractions", {
          nodeId: ID.go,
          interactions: {
            click: [{ actions: [{ do: "set", variable: "y_open00001", value: true }] }],
          },
        }),
      ),
      (doc) => expect(doc.variables?.y_open00001).toBeDefined(),
    );
    const bare = mustCommit(start, [
      op("object.remove", { sceneId: ID.scene, objectIds: ["o_box00001"] }),
    ]);
    const gone = mustCommit(bare, [
      op("material.remove", { sceneId: ID.scene, materialId: MATERIAL }),
    ]);
    const used = mustCommit(bare, [
      op("object.add", { sceneId: ID.scene, objects: [object("o_box00009")] }),
    ]);
    for (const [theirs, mine] of [
      [gone, used],
      [used, gone],
    ] as const) {
      const r = mergeDocuments(bare, theirs, mine);
      expect(r.ok && r.doc.scenes?.[ID.scene]?.materials[MATERIAL]).toBeTruthy();
    }
  });

  it("each writes in another cell of one table", () => {
    const cell = (row: number, column: number, text: string) => {
      const table = structuredClone(
        (
          (start.nodes[TABLE] as RuneNode).props as {
            table: { rows: { cells: { text: string }[] }[] };
          }
        ).table,
      );
      const at = table.rows[row]?.cells[column];
      if (at) at.text = text;
      return edit(op("table.set", { nodeId: TABLE, table }));
    };
    both(cell(1, 0, "left"), cell(1, 1, "right"), (doc, kinds) => {
      expect(JSON.stringify(doc.nodes[TABLE])).toMatch(/left.*right/);
      expect(kinds).toEqual([]);
    });
  });

  it("one deletes an instance or its component, the other fills its slot", () => {
    const filled = edit(
      insert(ID.instance, {
        id: "n_own000002",
        type: "text",
        props: { text: "more" },
        fills: ID.slot,
      }),
    );
    both(edit(op("node.delete", { nodeId: ID.instance })), filled, (doc, kinds) => {
      expect(doc.nodes[ID.instance]).toBeDefined();
      expect(doc.nodes.n_own000002).toBeDefined();
      expect(kinds).toContain("kept");
    });
  });

  it("one deletes a box into which the other moves something", () => {
    both(
      edit(op("node.delete", { nodeId: BOX })),
      edit(op("node.move", { nodeId: TEXT, parentId: BOX, index: 0 })),
      (doc) => expect(doc.nodes[TEXT]).toBeDefined(),
    );
  });
});

describe("the same words", () => {
  const say = (text: string) => edit(op("node.updateProps", { nodeId: TEXT, props: { text } }));

  it("replaced by both: both stand there, and it is said", () => {
    both(say("one red three"), say("one blue three"), (doc, kinds) => {
      const text = textOf(doc.nodes[TEXT] as RuneNode);
      expect(text).toContain("red");
      expect(text).toContain("blue");
      expect(kinds).toEqual(["both"]);
    });
  });

  it("written by both, or coming in twice: once", () => {
    expect(mergeText("one", "one two", "one two")).toBe("one two");
    expect(mergeText("one", "one two", "one two three")).toBe("one two three");
    expect(mergeText("one", "one two three", "one two")).toBe("one two three");
  });
});

describe("rules of a role", () => {
  it("hold for what is merged: the server would refuse it for ever", () => {
    const kept = edit(op("settings.keepRules", { role: "admin" }));
    const mine = edit(op("node.setRules", { nodeId: TEXT, rules: { size: { max: 40 } } }));
    const ruled = mustCommit(kept, [
      op("node.setRules", { nodeId: TEXT, rules: { size: { max: 30 } } }),
    ]);
    const as = (role: Role) => mergeDocuments(start, ruled, mine, { role });
    expect(as("admin").ok).toBe(true);
    expect(as("creator").ok).toBe(false);
  });
});
