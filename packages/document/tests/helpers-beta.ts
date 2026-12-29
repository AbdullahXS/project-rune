import type { Operation, RuneDocument } from "../src/index.ts";
import { fixture, insert, mustCommit } from "./helpers.ts";

export const op = (type: string, params: Record<string, unknown>): Operation => ({ type, params });
const sha = (c: string) => c.repeat(64);

export const ID = {
  photo: "a_photo0001",
  film: "a_film00001",
  chart: "a_chart0001",
  look: "a_look00001",
  section: "n_section01",
  title: "n_title0001",
  go: "n_go0000001",
  card: "n_card00001",
  cardText: "n_cardtext1",
  slot: "n_slot00001",
  slotText: "n_slottext1",
  instance: "n_cardinst1",
  own: "n_own000001",
  component: "c_card00001",
  set: "t_card00001",
  slotProperty: "q_slot00001",
  menu: "p_menu00001",
  comp: "k_film00001",
  inner: "k_inner0001",
  scene: "s_scene0001",
  clip: "l_clip00001",
} as const;

const layer = (id: string, type: string, props: Record<string, unknown>) => ({
  id,
  type,
  name: type,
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
  props,
});
/** Runs, stands still, then runs backwards. */
const time = {
  v: 0,
  keys: [
    { t: 0, v: 0 },
    { t: 2, v: 2 },
    { t: 3, v: 2 },
    { t: 5, v: 0 },
  ],
};
const composition = (id: string, layers: ReturnType<typeof layer>[]) => ({
  id,
  name: "Film",
  width: 1920,
  height: 1080,
  fps: 30,
  duration: 5,
  background: "#000000",
  motionBlur: { enabled: false, shutter: 180, samples: 16 },
  layers: Object.fromEntries(layers.map((l) => [l.id, l])),
  layerOrder: layers.map((l) => l.id),
});

export const credit = {
  author: "Ada Example",
  license: "Bought, one campaign",
  until: "2027-06-30",
  note: "Not for billboards.",
  proof: {
    name: "receipt.pdf",
    key: `local/${sha("c")}`,
    mime: "application/pdf",
    bytes: 1200,
    sha256: sha("c"),
  },
};

/** A project that uses every field that came with 0.5.0, made through operations. */
export function betaProject(): RuneDocument {
  const { doc, rootId } = fixture("beta");
  const home = doc.pageOrder[0] as string;
  const playback = {
    offset: 0,
    speed: 1,
    volume: { v: 1 },
    fadeIn: 0,
    fadeOut: 0,
    time,
    keepPitch: true,
  };
  return mustCommit(doc, [
    op("asset.add", {
      asset: {
        id: ID.photo,
        kind: "image",
        name: "Harbour",
        wide: true,
        storage: {
          key: `local/${sha("a")}`,
          mime: "image/png",
          bytes: 10,
          width: 400,
          height: 300,
          sha256: sha("a"),
        },
        origin: "library",
      },
    }),
    op("asset.add", {
      asset: {
        id: ID.film,
        kind: "video",
        name: "Waves",
        storage: {
          key: `local/${sha("b")}`,
          mime: "video/mp4",
          bytes: 99,
          sha256: sha("b"),
          duration: 8,
          width: 1920,
          height: 1080,
          fps: 25,
          hasAudio: true,
        },
        origin: "upload",
      },
    }),
    op("asset.add", {
      asset: {
        id: ID.look,
        kind: "look",
        name: "Warm",
        storage: {
          key: `local/${sha("d")}`,
          mime: "application/x-cube",
          bytes: 50,
          sha256: sha("d"),
        },
        origin: "upload",
        credit: { author: "Ada Example" },
      },
    }),
    op("asset.add", {
      asset: {
        id: ID.chart,
        kind: "vector",
        name: "Visitors",
        viewBox: [0, 0, 400, 300],
        nodes: {},
        rootIds: [],
        origin: "generated",
        chart: {
          type: "bar",
          table: { columns: ["Month", "Visitors"], rows: [{ label: "May", values: [12] }] },
          width: 400,
          height: 300,
          colors: ["#112233"],
          text: "#000000",
          line: "#cccccc",
          ground: "#ffffff",
          textSize: 12,
          legend: "none",
          source: { name: "Town hall", url: "https://example.org/numbers", date: "2026-05-31" },
        },
      },
    }),
    op("asset.describe", {
      assetIds: [ID.photo, ID.chart],
      addTags: ["sea", "summer"],
      credit,
      from: { library: "pack:nature", id: "harbour", version: "1" },
      addedAt: "2026-12-29T10:00:00.000Z",
    }),
    op("token.upsert", {
      group: "color",
      key: "accent",
      value: {
        value: "#E4002B",
        role: "accent",
        spot: { name: "PANTONE 185 C", cmyk: [0, 93, 79, 0] },
      },
    }),
    op("page.add", { pageId: ID.menu, rootId: "n_menuroot1", name: "Menu", slug: "menu" }),
    op("page.setOverlay", { pageId: ID.menu, overlay: { position: "left" } }),
    insert(rootId, {
      id: ID.section,
      type: "section",
      stays: true,
      children: [
        {
          id: ID.title,
          type: "heading",
          props: { text: "Open all summer", level: 1 },
          style: { base: { fontAxes: { wght: 640, opsz: 72 } } },
        },
        {
          id: ID.go,
          type: "button",
          props: { label: "Menu" },
          interactions: {
            hover: [{ actions: [{ do: "open", pageId: ID.menu }] }],
          },
        },
        {
          id: "n_photo0001",
          type: "image",
          props: { assetId: ID.photo },
          style: { base: { flowAround: { distance: 24 } }, mobile: { flowAround: "none" } },
        },
        {
          id: ID.card,
          type: "frame",
          children: [
            { id: ID.cardText, type: "text", props: { text: "Card" } },
            {
              id: ID.slot,
              type: "frame",
              children: [{ id: ID.slotText, type: "text", props: { text: "Usual" } }],
            },
          ],
        },
      ],
    }),
    op("node.setInteractions", {
      nodeId: ID.go,
      interactions: {
        click: [
          {
            actions: [
              {
                do: "go",
                href: "/menu",
                transition: { kind: "push", from: "left", duration: 300, easing: "ease-out" },
              },
            ],
          },
        ],
        hover: [
          {
            actions: [
              { do: "open", pageId: ID.menu, transition: { kind: "dissolve", duration: 200 } },
            ],
          },
        ],
      },
    }),
    op("node.setInteractions", {
      nodeId: rootId,
      interactions: {
        delay: { after: 3000, rules: [{ actions: [{ do: "open", pageId: ID.menu }] }] },
      },
    }),
    op("settings.update", {
      prototype: { startPageId: home, device: { name: "Phone", width: 390, height: 844 } },
    }),
    op("component.create", {
      nodeId: ID.card,
      name: "Card",
      componentId: ID.component,
      instanceId: ID.instance,
    }),
    op("component.setOrigin", {
      componentId: ID.component,
      from: { library: "mine", id: "card", version: "3" },
    }),
    op("componentSet.create", { setId: ID.set, componentIds: [ID.component] }),
    op("componentSet.addProperty", {
      setId: ID.set,
      propertyId: ID.slotProperty,
      name: "Content",
      kind: "slot",
      parts: [ID.slot],
    }),
    insert(ID.instance, {
      id: ID.own,
      type: "text",
      props: { text: "Own words" },
      fills: ID.slot,
    }),
    op("scene.add", {
      scene: {
        id: ID.scene,
        name: "Scene",
        objects: {},
        objectOrder: [],
        materials: {},
        background: null,
        environment: {
          source: { kind: "studio", preset: "soft" },
          intensity: { v: 1 },
          rotation: { v: 0 },
        },
      },
    }),
    op("composition.add", { composition: composition(ID.inner, []) }),
    op("composition.add", {
      composition: composition(ID.comp, [
        layer(ID.clip, "video", { assetId: ID.film, ...playback }),
        layer("l_inner00001", "comp", { compId: ID.inner, offset: 0, speed: 1, time }),
        layer("l_scene00001", "scene", {
          sceneId: ID.scene,
          width: 1920,
          height: 1080,
          offset: 0,
          speed: 1,
          time,
        }),
      ]),
    }),
    op("language.set", { lang: "de", currency: "EUR" }),
    op("language.set", { lang: "ar", currency: "AED" }),
    op("language.translate", {
      lang: "de",
      texts: {
        [ID.title]: {
          words: {
            text: "Den ganzen Sommer offen",
            runs: [{ start: 4, end: 10, color: { token: "color.accent" } }],
            of: "Open all summer",
          },
        },
        [ID.go]: { words: { text: "Karte" }, label: "Karte öffnen", href: "/karte" },
        [ID.instance]: { parts: { [ID.cardText]: { text: "Karte" } } },
      },
      pages: { [home]: { title: "Hafen", description: "Offen von Mai bis September." } },
    }),
    op("language.translate", {
      lang: "ar",
      texts: { [ID.title]: { words: { text: "مفتوح طوال الصيف" } } },
    }),
  ]);
}
