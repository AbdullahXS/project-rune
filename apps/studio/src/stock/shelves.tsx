/** What is built in, one shelf for each kind. Nothing here needs a connection. */
import { type Asset, createId, type Recipe, sequentialIds, type VectorAsset } from "@rune/document";
import {
  cube,
  GRADIENTS,
  generator,
  LIGHTS,
  type LightRig,
  LOOKS,
  type Look,
  lightAt,
  radiance,
  recipeOf,
  SOUNDS,
  STOCK_TEXTURES,
  type StockSound,
  type StockTexture,
  wav,
} from "@rune/generate";
import { iconFromPath, SHAPES } from "@rune/graphics";
import { ICON_DATA } from "@rune/graphics/icon-data";
import { MORE_ICON_DATA } from "@rune/graphics/icons-more-data";
import * as ART from "@rune/patterns/art";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addOp,
  asBackground,
  gradientAsset,
  gradientBackground,
  imageAsset,
  keep,
  place,
} from "../create/place.ts";
import { paintFile, preview } from "../create/raster.ts";
import { svgUrl } from "../create/svg.ts";
import { run } from "../editor/commands.ts";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { importFile } from "../features/assets/import.ts";
import { getPlatform } from "../platform/index.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { Button } from "../ui/primitives.tsx";
import type { StockKind } from "./kinds.ts";
import { MusicShelf } from "./music/MusicShelf.tsx";
import { createSearch, type Described } from "./search.ts";
import { Tile } from "./Tile.tsx";

export interface ShelfProps {
  words: string[];
  /** Says what happened, or what went wrong. */
  say: (message: string) => void;
  onClose: () => void;
}

/** What was asked for, best first. `describe` must stay the same function. */
export function useFound<T>(
  items: readonly T[],
  describe: (item: T) => Described,
  words: string[],
): T[] {
  const search = useMemo(() => createSearch(items, describe), [items, describe]);
  const query = words.join(" ");
  return useMemo(() => search(query), [search, query]);
}

const save = (bytes: BlobPart, name: string, type: string) =>
  getPlatform().files.save(new Blob([bytes], { type }), name);

/** A grid that shows a first part of a long list, and the rest when asked. */
export function Grid<T>({
  items,
  step,
  render,
  wide,
}: {
  items: readonly T[];
  step: number;
  render: (item: T) => React.ReactNode;
  wide?: boolean;
}) {
  const [shown, setShown] = useState(step);
  if (items.length === 0) return <p className="hint">Nothing built in by that name</p>;
  return (
    <>
      <ul className={wide ? "stock-grid stock-wide" : "stock-grid"}>
        {items.slice(0, shown).map(render)}
      </ul>
      {items.length > shown ? (
        <Button onPress={() => setShown(shown + step * 2)}>
          Show more ({items.length - shown})
        </Button>
      ) : null}
    </>
  );
}

/** Puts it on the page and closes, or keeps it and stays. */
function useUse({ say, onClose }: ShelfProps) {
  const store = useEditorStore();
  return {
    store,
    placing: (asset: Asset & { kind: "vector" | "image" }) => {
      if (place(store, asset)) onClose();
      else say("It could not be placed here.");
    },
    keeping: (asset: Asset) => {
      if (keep(store, asset)) say(`${asset.name} is in Assets`);
    },
  };
}

// ── artwork ──────────────────────────────────────────────────────────────────

const FALLBACK: Record<string, string> = {
  bg: "#FFFFFF",
  surface: "#F1F2F4",
  text: "#111827",
  muted: "#6B7280",
  accent: "#2563EB",
  onAccent: "#FFFFFF",
  border: "#D1D5DB",
  pop: "#F59E0B",
};

/** Tokens the project has stay tokens; the others become plain colours. */
function settle(asset: VectorAsset, colors: Record<string, unknown>): VectorAsset {
  const fix = <T,>(paint: T): T | string => {
    if (typeof paint !== "object" || paint === null || !("token" in paint)) return paint;
    const key = String(paint.token).slice("color.".length);
    return key in colors ? paint : (FALLBACK[key] ?? "#808080");
  };
  const nodes = Object.fromEntries(
    Object.entries(asset.nodes).map(([id, node]) => [
      id,
      {
        ...node,
        ...(node.fill !== undefined && { fill: fix(node.fill) }),
        ...(node.stroke !== undefined && { stroke: fix(node.stroke) }),
      },
    ]),
  ) as VectorAsset["nodes"];
  return { ...asset, nodes };
}

function useColours() {
  const colors = useEditor((s) => s.doc.dna.color);
  return useMemo(
    () => ({
      colors,
      resolve: (path: string) => {
        const key = path.replace(/^color\./, "");
        return colors[key]?.value ?? FALLBACK[key];
      },
    }),
    [colors],
  );
}

const DRAWINGS = [
  "mountains",
  "quay",
  "tableByWindow",
  "avenue",
  "sunWaves",
  "bauhaus",
  "concentric",
  "blobs",
  "bottle",
  "cup",
  "bowl",
  "burger",
  "pizza",
  "produce",
  "plant",
  "headphones",
  "chair",
  "house",
  "avatar",
  "mapRoute",
  "payCard",
  "codeWindow",
  "phoneMock",
  "dashboardMock",
  "seal",
  "quoteMarks",
  "burst",
  "dots",
  "stripes",
  "arches",
  "squiggle",
] as const;

const named = ({ name }: { name: string }) => ({ name });

function Illustrations(props: ShelfProps) {
  const { colors, resolve } = useColours();
  const { placing, keeping } = useUse(props);
  const all = useMemo(
    () =>
      DRAWINGS.map((key) => {
        const art = (ART[key] as () => ART.Art)();
        return settle(ART.artAsset(art, sequentialIds(key)), colors);
      }),
    [colors],
  );
  const found = useFound(all, named, props.words);
  // New ids each time, so two copies never share shapes.
  const made = (asset: VectorAsset) => ({ ...asset, id: createId("a") });
  return (
    <Grid
      items={found}
      step={60}
      wide
      render={(a) => (
        <Tile
          key={a.id}
          name={a.name}
          picture={<img src={svgUrl(a, resolve)} alt="" />}
          actions={[
            { id: "place", label: "Place", run: () => placing(made(a)) },
            { id: "keep", label: "Keep in Assets", run: () => keeping(made(a)) },
          ]}
        />
      )}
    />
  );
}

type IconRow = readonly [string, string, string];
const ALL_ICONS: IconRow[] = [...ICON_DATA, ...MORE_ICON_DATA].sort((a, b) =>
  a[0] < b[0] ? -1 : 1,
);

const describeIcon = ([name, more]: IconRow) => ({ name, more });

function Icons(props: ShelfProps) {
  const { colors } = useColours();
  const { placing, keeping } = useUse(props);
  const found = useFound(ALL_ICONS, describeIcon, props.words);
  const made = ([name, , d]: IconRow) =>
    iconFromPath(name, d, { ...(!("text" in colors) && { stroke: FALLBACK.text as string }) });
  return (
    <>
      <Grid
        items={found}
        step={150}
        render={(row) => (
          <Tile
            key={row[0]}
            name={row[0]}
            picture={
              <svg viewBox="0 0 24 24" className="stock-icon" aria-hidden="true">
                <path d={row[2]} />
              </svg>
            }
            actions={[
              { id: "place", label: "Place", run: () => placing(made(row)) },
              { id: "keep", label: "Keep in Assets", run: () => keeping(made(row)) },
            ]}
          />
        )}
      />
      <p className="hint">Lucide, ISC licence</p>
    </>
  );
}

const describeShape = (s: (typeof SHAPES)[number]) => ({
  name: s.name,
  more: s.keywords.join(" "),
});

function Shapes(props: ShelfProps) {
  const { resolve } = useColours();
  const { placing, keeping } = useUse(props);
  const found = useFound(SHAPES, describeShape, props.words);
  return (
    <Grid
      items={found}
      step={80}
      render={(s) => (
        <Tile
          key={s.id}
          name={s.name}
          picture={<img src={svgUrl(s.create(), resolve)} alt="" />}
          actions={[
            { id: "place", label: "Place", run: () => placing(s.create()) },
            { id: "keep", label: "Keep in Assets", run: () => keeping(s.create()) },
          ]}
        />
      )}
    />
  );
}

// ── gradients ────────────────────────────────────────────────────────────────

const css = ({ type, angle = 180, stops }: (typeof GRADIENTS)[number]["gradient"]) => {
  const list = stops.map((s) => `${s.color as string} ${s.at}%`).join(", ");
  return type === "radial"
    ? `radial-gradient(circle, ${list})`
    : `linear-gradient(${angle}deg, ${list})`;
};

function Gradients(props: ShelfProps) {
  const { store, placing, keeping } = useUse(props);
  const found = useFound(GRADIENTS, named, props.words);
  return (
    <Grid
      items={found}
      step={80}
      render={(g) => (
        <Tile
          key={g.id}
          name={g.name}
          picture={<span className="stock-fill" style={{ background: css(g.gradient) }} />}
          actions={[
            { id: "place", label: "Place", run: () => placing(gradientAsset(g.name, g.gradient)) },
            {
              id: "fill",
              label: "As background",
              run: () => gradientBackground(store, g.gradient) && props.onClose(),
            },
            {
              id: "keep",
              label: "Keep in Assets",
              run: () => keeping(gradientAsset(g.name, g.gradient)),
            },
          ]}
        />
      )}
    />
  );
}

// ── textures ─────────────────────────────────────────────────────────────────

function Painted({ job }: { job: Parameters<typeof preview>[0] }) {
  const [url, setUrl] = useState<string>();
  const key = JSON.stringify(job);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key holds the whole job
  useEffect(() => {
    let live = true;
    void preview(job).then(
      (made) => live && setUrl(made),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [key]);
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="stock-fill stock-wait" />;
}

const requestOf = (t: StockTexture) => ({ seed: t.seed, settings: t.settings, colors: t.colors });

async function textureAsset(t: StockTexture) {
  const gen = generator(t.generator)!;
  const side = 2048;
  const blob = await paintFile({
    generator: gen.id,
    request: requestOf(t),
    width: side,
    height: side,
  });
  const recipe: Recipe = recipeOf(gen, requestOf(t));
  return imageAsset(blob, t.name, { width: side, height: side }, { recipe, origin: "library" });
}

/** Light and soft ones also serve as pictures. */
const PICTURE_LIKE = ["mesh", "bokeh", "light-leak", "clouds"];

const PICTURE_TEXTURES = STOCK_TEXTURES.filter((t) => PICTURE_LIKE.includes(t.generator));
const describeTexture = (t: StockTexture) => ({ name: t.name, more: t.generator });

function Textures({ pictures, ...props }: ShelfProps & { pictures?: boolean }) {
  const { store, placing, keeping } = useUse(props);
  const found = useFound(
    pictures ? PICTURE_TEXTURES : STOCK_TEXTURES,
    describeTexture,
    props.words,
  );
  const paint = async (
    t: StockTexture,
    use: (a: Awaited<ReturnType<typeof textureAsset>>) => unknown,
  ) => {
    props.say(`Painting ${t.name}…`);
    try {
      await use(await textureAsset(t));
    } catch {
      props.say(`${t.name} could not be painted.`);
    }
  };
  return (
    <Grid
      items={found}
      step={40}
      render={(t) => (
        <Tile
          key={t.id}
          name={t.name}
          picture={
            <Painted
              job={{ generator: t.generator, request: requestOf(t), width: 128, height: 128 }}
            />
          }
          actions={[
            { id: "place", label: "Place", run: () => paint(t, placing) },
            {
              id: "fill",
              label: "As background",
              run: () =>
                paint(t, async (a) => {
                  const gen = generator(t.generator);
                  if (await asBackground(store, a, gen?.kind === "raster" && gen.tileable))
                    props.onClose();
                }),
            },
            { id: "keep", label: "Keep in Assets", run: () => paint(t, keeping) },
          ]}
        />
      )}
    />
  );
}

// ── sounds ───────────────────────────────────────────────────────────────────

const describeSound = (s: StockSound) => ({ name: s.name, more: s.group });

function Sounds(props: ShelfProps) {
  const { keeping } = useUse(props);
  const player = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = () => {
    player.current?.pause();
    if (player.current) URL.revokeObjectURL(player.current.src);
    player.current = null;
    setPlaying(null);
  };
  useEffect(
    () => () => {
      player.current?.pause();
    },
    [],
  );
  const play = (s: StockSound) => {
    const again = playing === s.id;
    stop();
    if (again) return;
    const audio = new Audio(
      URL.createObjectURL(new Blob([wav(s.render())], { type: "audio/wav" })),
    );
    audio.addEventListener("ended", stop);
    player.current = audio;
    setPlaying(s.id);
    void audio.play().catch(() => props.say("This sound could not be played."));
  };
  const store = async (s: StockSound) => {
    const result = await importFile(
      new File([wav(s.render())], `${s.name}.wav`, { type: "audio/wav" }),
    );
    if (result.ok && result.asset.kind === "audio")
      keeping({ ...result.asset, origin: "generated" });
    else props.say(result.ok ? "That is not a sound." : result.message);
  };
  const found = useFound(SOUNDS, describeSound, props.words);
  return (
    <ul className="stock-list">
      {found.map((s) => (
        <li key={s.id}>
          <Button
            aria-label={`${playing === s.id ? "Stop" : "Play"} ${s.name}`}
            onPress={() => play(s)}
          >
            {playing === s.id ? "Stop" : "Play"}
          </Button>
          <span>{s.name}</span>
          <span className="stock-note">
            {s.group} · {Math.round(s.seconds * 100) / 100} s
          </span>
          <Button aria-label={`Keep ${s.name} in Assets`} onPress={() => void store(s)}>
            Keep
          </Button>
          <Button
            aria-label={`Save ${s.name} as WAV`}
            onPress={() => void save(wav(s.render()), `${s.id}.wav`, "audio/wav")}
          >
            WAV
          </Button>
        </li>
      ))}
    </ul>
  );
}

// ── colour looks ─────────────────────────────────────────────────────────────

/** Sky, skin, leaf, stone and shadow: enough to see what a look does. */
const SAMPLE = {
  generator: "mesh",
  request: {
    seed: 9,
    settings: { points: 6, soft: 20, warp: 20 },
    colors: ["#6FA8DC", "#D9A06B", "#4C7A3D", "#EDEAE2", "#1B1D24"],
  },
  width: 128,
  height: 128,
};

/** The selected picture element and its file, if that is what is selected. */
function selectedPicture(store: EditorStore) {
  const { doc, selection } = store.getState();
  const node = selection ? doc.nodes[selection] : undefined;
  const id = node?.type === "image" ? (node.props as { assetId?: string | null }).assetId : null;
  const asset = id ? doc.assets[id] : undefined;
  return node && asset?.kind === "image" ? { nodeId: node.id, asset } : null;
}

async function applyLook(store: EditorStore, look: Look): Promise<string> {
  const picture = selectedPicture(store);
  if (!picture) return "Select a picture on the page first.";
  const { storage, name } = picture.asset;
  const found = await getPlatform().blobs.get(storage.sha256);
  if (!found) return "The picture file is missing.";
  const source = new Blob([found.bytes as Uint8Array<ArrayBuffer>], { type: storage.mime });
  const blob = await paintFile({ ...SAMPLE, source, grade: look.grade });
  // A new picture, so the original stays in Assets and in every other place.
  const asset = await imageAsset(blob, `${name} · ${look.name}`, storage);
  const ok = run(
    store,
    [
      addOp(asset),
      {
        type: "node.updateProps",
        params: { nodeId: picture.nodeId, props: { assetId: asset.id } },
      },
    ],
    `Look: ${look.name}`,
  );
  return ok ? "" : "The look could not be applied.";
}

function Looks(props: ShelfProps) {
  const store = useEditorStore();
  const apply = async (look: Look) => {
    props.say(`Applying ${look.name}…`);
    try {
      const problem = await applyLook(store, look);
      if (problem) props.say(problem);
      else props.onClose();
    } catch {
      props.say("The look could not be applied.");
    }
  };
  const found = useFound(LOOKS, named, props.words);
  return (
    <Grid
      items={found}
      step={48}
      render={(look) => (
        <Tile
          key={look.id}
          name={look.name}
          picture={<Painted job={{ ...SAMPLE, grade: look.grade }} />}
          actions={[
            { id: "apply", label: "Apply to selected picture", run: () => apply(look) },
            {
              id: "cube",
              label: "Save .cube",
              run: () => save(cube(look), `${look.id}.cube`, "text/plain"),
            },
          ]}
        />
      )}
    />
  );
}

// ── 3D light ─────────────────────────────────────────────────────────────────

/** The surroundings unrolled, brought into screen range. */
function thumbOfLight(rig: LightRig): string {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 48;
  const context = canvas.getContext("2d");
  if (!context) return "";
  const pixels = context.createImageData(96, 48);
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 96; x++) {
      const light = lightAt(rig, (x / 96) * 360 - 180, 90 - (y / 48) * 180);
      const at = (y * 96 + x) * 4;
      for (let c = 0; c < 3; c++)
        pixels.data[at + c] = 255 * (light[c]! / (1 + light[c]!)) ** (1 / 2.2);
      pixels.data[at + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

const describeLight = (l: LightRig) => ({ name: l.name, more: "light" });

function Lights(props: ShelfProps) {
  const { keeping } = useUse(props);
  const add = async (rig: LightRig) => {
    const info = await getPlatform().blobs.put(radiance(rig, 1024), "image/vnd.radiance");
    keeping({
      id: createId("a"),
      kind: "environment",
      name: rig.name,
      origin: "generated",
      storage: {
        key: `local/${info.sha256}`,
        mime: "image/vnd.radiance",
        bytes: info.size,
        sha256: info.sha256,
      },
    });
  };
  const found = useFound(LIGHTS, describeLight, props.words);
  return (
    <Grid
      items={found}
      step={24}
      wide
      render={(rig) => (
        <Tile
          key={rig.id}
          name={rig.name}
          picture={<img src={thumbOfLight(rig)} alt="" />}
          actions={[
            { id: "keep", label: "Keep in Assets", run: () => add(rig) },
            {
              id: "save",
              label: "Save .hdr",
              run: () => save(radiance(rig, 1024), `${rig.id}.hdr`, "image/vnd.radiance"),
            },
          ]}
        />
      )}
    />
  );
}

export const SHELVES: Partial<Record<StockKind, (props: ShelfProps) => React.ReactNode>> = {
  pictures: (p) => <Textures {...p} pictures />,
  illustrations: Illustrations,
  icons: Icons,
  textures: Textures,
  gradients: Gradients,
  shapes: Shapes,
  music: MusicShelf,
  sounds: Sounds,
  looks: Looks,
  scene: Lights,
};
