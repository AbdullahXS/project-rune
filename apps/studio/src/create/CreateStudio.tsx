/**
 * Make material by rule: choose a generator, change it live, compare variations, then put the
 * result on the page. With `onAsset` it hands the result to whoever opened it instead.
 */
import type { Asset, Operation } from "@rune/document";
import {
  type AnyGenerator,
  type Category,
  codeProblem,
  contrastPairs,
  defaultFormat,
  FORMATS,
  type FormatId,
  GENERATORS,
  generator,
  HARMONIES,
  type Harmony,
  isFormat,
  palette,
  paletteFromPixels,
  parseColor,
  recipeOf,
  type Settings,
  settingsOf,
  shuffle,
  takes,
  type VectorRequest,
  vectorAsset,
} from "@rune/generate";
import { Shuffle } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { openDesignDialog } from "../editor/generate/state.ts";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { useEngineSettings } from "../engine/settings.ts";
import { sniffImage } from "../features/assets/sniff.ts";
import { getPlatform } from "../platform/index.ts";
import { Button } from "../ui/primitives.tsx";
import { Art, hexColours } from "./Art.tsx";
import { addOp, asBackground, imageAsset, keep, place } from "./place.ts";
import { paintFile } from "./raster.ts";
import { SettingFields } from "./SettingFields.tsx";
import { clearEdited, editedAsset, wantedGenerator } from "./state.ts";
import { tokenColour } from "./svg.ts";
import "./create.css";

const CATEGORIES: Category[] = [
  "Patterns",
  "Shapes",
  "Decoration",
  "Scenes",
  "Logo marks",
  "Codes",
  "Textures",
];
const SIZES = [1024, 2048, 4096];
const SHAPES = { square: [1, 1], landscape: [16, 9], portrait: [4, 5] } as const;

export interface CreateProps {
  onClose: () => void;
  /** Receives the finished asset and the operation that adds it. Nothing is placed. */
  onAsset?: (asset: Asset, ops: Operation[]) => void;
}

interface Made {
  gen: AnyGenerator;
  settings: Settings;
  seed: number;
  colors: string[];
  format: FormatId;
}

const fresh = (gen: AnyGenerator, seed = 1): Made => ({
  gen,
  settings: settingsOf(gen),
  seed,
  colors: gen.colors,
  format: defaultFormat(gen.id),
});

const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] as number;

export default function CreateStudio({ onClose, onAsset }: CreateProps) {
  const store = useEditorStore();
  const dna = useEditor((s) => s.doc.dna);
  const resolve = useMemo(() => tokenColour({ dna }), [dna]);
  const layoutsOff = useEngineSettings().off.includes("generate");
  // Opened on something made here: its recipe is the starting point, and it can be updated.
  const [editing] = useState(() => {
    const id = editedAsset();
    const asset = id ? store.getState().doc.assets[id] : undefined;
    const recipe = asset?.kind === "vector" || asset?.kind === "image" ? asset.recipe : undefined;
    const gen = recipe && generator(recipe.generator);
    return asset && recipe && gen ? { asset, recipe, gen } : null;
  });
  useEffect(clearEdited, []);
  const [made, setMade] = useState<Made>(() => {
    if (!editing)
      return fresh((generator(wantedGenerator() ?? "") ?? generator("geometric")) as AnyGenerator);
    const { gen, recipe } = editing;
    const format = recipe.settings.format;
    return {
      gen,
      settings: settingsOf(gen, recipe.settings),
      seed: recipe.seed,
      colors: recipe.colors,
      format: isFormat(format) ? format : defaultFormat(gen.id),
    };
  });
  const [locked, setLocked] = useState<ReadonlySet<string>>(new Set());
  const [size, setSize] = useState(2048);
  const [shape, setShape] = useState<keyof typeof SHAPES>("square");
  const [harmony, setHarmony] = useState<Harmony>("analogous");
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const abort = useRef<AbortController | null>(null);

  const { gen } = made;
  const request: VectorRequest = useMemo(
    () => ({ settings: made.settings, seed: made.seed, colors: made.colors, format: made.format }),
    [made],
  );
  const shown = useDeferredValue(request);
  // The row stays put while one of its own is chosen; it changes with the settings or colours.
  const [row, setRow] = useState<VectorRequest>(request);
  const offered = useMemo(() => takes(gen, row, locked), [gen, row, locked]);
  const hard = gen.category === "Codes" && codeProblem(hexColours(made.colors, resolve));
  const pairs = contrastPairs(hexColours(made.colors, resolve)).slice(0, 3);

  const change = (next: Partial<Made>) => {
    const after = { ...made, ...next };
    setMade(after);
    setRow({
      settings: after.settings,
      seed: after.seed,
      colors: after.colors,
      format: after.format,
    });
  };
  const choose = (next: AnyGenerator) => {
    setLocked(new Set());
    const after = fresh(next, made.seed);
    setMade(after);
    setRow({
      settings: after.settings,
      seed: after.seed,
      colors: after.colors,
      format: after.format,
    });
  };

  const projectColours = () => {
    const entries = Object.entries(dna.color);
    const rank = ["accent", "text", "muted", "surface"];
    const ground = entries.find(([, c]) => c.role === "bg") ?? entries[0];
    if (!ground) return;
    const inks = entries
      .filter(([key]) => key !== ground[0])
      .sort(
        ([, a], [, b]) =>
          (rank.indexOf(a.role ?? "") + 1 || 9) - (rank.indexOf(b.role ?? "") + 1 || 9),
      )
      .slice(0, 4);
    change({ colors: [ground, ...inks].map(([key]) => `color.${key}`) });
  };

  const fromPicture = async () => {
    const file = await getPlatform().files.open(["image/png", "image/jpeg", "image/webp"]);
    if (!file) return;
    setMessage("");
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (file.size > 50 * 1024 * 1024 || !sniffImage(head)) {
      return setMessage("Choose a picture smaller than 50 MB.");
    }
    try {
      const bitmap = await createImageBitmap(file, { resizeWidth: 96, resizeHeight: 96 });
      const context = new OffscreenCanvas(96, 96).getContext("2d");
      context?.drawImage(bitmap, 0, 0);
      bitmap.close();
      const found = context ? paletteFromPixels(context.getImageData(0, 0, 96, 96).data) : [];
      if (found.length < 2) return setMessage("That picture has too few colours.");
      change({ colors: found });
    } catch {
      setMessage("The picture could not be read.");
    }
  };

  /** The finished asset at full size. */
  const finish = useCallback(
    async (signal: AbortSignal): Promise<Asset & { kind: "vector" | "image" }> => {
      if (gen.kind === "vector") return vectorAsset(gen, request);
      const [w, h] = SHAPES[shape];
      const width = Math.round((size * w) / Math.max(w, h));
      const height = Math.round((size * h) / Math.max(w, h));
      setProgress(0);
      const blob = await paintFile(
        {
          generator: gen.id,
          request: { ...request, colors: hexColours(made.colors, resolve) },
          width,
          height,
        },
        signal,
        setProgress,
      );
      return imageAsset(blob, gen.label, { width, height }, { recipe: recipeOf(gen, request) });
    },
    [gen, request, shape, size, made.colors, resolve],
  );

  const act = async (use: (asset: Asset & { kind: "vector" | "image" }) => unknown) => {
    const control = new AbortController();
    abort.current = control;
    setMessage("");
    try {
      const asset = await finish(control.signal);
      if ((await use(asset)) !== false) onClose();
      else setMessage("It could not be put there.");
    } catch (error) {
      if (!control.signal.aborted) {
        setMessage(error instanceof Error ? error.message : "That did not work.");
      }
    } finally {
      setProgress(null);
    }
  };

  const update = () =>
    act((asset) => {
      if (!editing) return false;
      const next = { ...asset, id: editing.asset.id, name: editing.asset.name };
      const r = store
        .getState()
        .dispatch([{ type: "asset.replace", params: { asset: next } }], { label: "Update" });
      if (!r.ok) throw new Error(r.error.message);
      return true;
    });

  const canUpdate = editing && editing.gen.kind === gen.kind && !onAsset;
  const busy = progress !== null;

  return (
    <div className="create">
      <nav className="create-list" aria-label="Generators">
        {!layoutsOff && !onAsset ? (
          <section>
            <h3>Layouts</h3>
            <Button
              onPress={() => {
                onClose();
                openDesignDialog({ kind: "new" });
              }}
            >
              Design from words
            </Button>
            <Button
              onPress={() => {
                onClose();
                openDesignDialog({ kind: "versions", pageId: store.getState().activePageId });
              }}
            >
              Page versions
            </Button>
          </section>
        ) : null}
        {CATEGORIES.map((category) => (
          <section key={category} data-category={category}>
            <h3>{category}</h3>
            <div className="create-gens">
              {GENERATORS.filter((g) => g.category === category).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="create-gen"
                  aria-pressed={g.id === gen.id}
                  onClick={() => choose(g)}
                >
                  <span className="create-thumb">
                    <Art gen={g} request={{ seed: 4 }} resolve={resolve} side={72} />
                  </span>
                  <span>{g.label}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </nav>

      <div className="create-stage">
        <figure className="create-preview" aria-label={`${gen.label} preview`}>
          <Art gen={gen} request={shown} resolve={resolve} side={480} />
        </figure>
        <fieldset className="create-variations" aria-label="Variations">
          {offered.map((take, i) => {
            const settings = take.settings ?? made.settings;
            const chosen =
              take.seed === made.seed && JSON.stringify(settings) === JSON.stringify(made.settings);
            return (
              <button
                key={take.seed}
                type="button"
                aria-label={`Variation ${i + 1}`}
                aria-pressed={chosen}
                onClick={() => setMade((m) => ({ ...m, seed: take.seed, settings }))}
              >
                <Art gen={gen} request={take} resolve={resolve} side={96} />
              </button>
            );
          })}
        </fieldset>
      </div>

      <aside className="create-settings" aria-label="Settings">
        <div className="create-scroll">
          <Button
            onPress={() =>
              change({ settings: shuffle(gen, made.settings, locked, newSeed()), seed: newSeed() })
            }
          >
            <Shuffle size={16} strokeWidth={1.5} aria-hidden /> Shuffle
          </Button>
          <SettingFields
            list={gen.settings}
            values={made.settings}
            locked={locked}
            onChange={(key, value) => change({ settings: { ...made.settings, [key]: value } })}
            onLock={(key, on) =>
              setLocked((old) => {
                const next = new Set(old);
                if (on) next.add(key);
                else next.delete(key);
                return next;
              })
            }
          />
          <h3>Colours</h3>
          <div className="create-colours">
            {hexColours(made.colors, resolve).map((hex, i) => (
              <input
                // biome-ignore lint/suspicious/noArrayIndexKey: the place in the list is the identity
                key={i}
                type="color"
                aria-label={i === 0 ? "Ground colour" : `Colour ${i}`}
                value={parseColor(hex).toLowerCase()}
                onChange={(e) =>
                  change({ colors: made.colors.map((c, k) => (k === i ? e.target.value : c)) })
                }
              />
            ))}
          </div>
          <div className="create-row">
            <Button onPress={projectColours}>Project colours</Button>
            <Button onPress={() => void fromPicture()}>From picture</Button>
          </div>
          <div className="create-row">
            <select
              aria-label="Harmony"
              value={harmony}
              onChange={(e) => setHarmony(e.target.value as Harmony)}
            >
              {HARMONIES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <Button
              onPress={() =>
                change({
                  colors: palette(hexColours(made.colors, resolve)[1] ?? "#2563EB", harmony),
                })
              }
            >
              From first colour
            </Button>
          </div>
          {hard ? (
            <p className="field-error" role="status">
              {hard}
            </p>
          ) : null}
          {pairs.length > 0 ? (
            <ul className="create-pairs" aria-label="Readable pairs">
              {pairs.map((p) => (
                <li key={p.text + p.ground} style={{ background: p.ground, color: p.text }}>
                  Aa {p.ratio.toFixed(1)}
                </li>
              ))}
            </ul>
          ) : null}
          <h3>Size</h3>
          {gen.kind === "vector" ? (
            <select
              aria-label="Format"
              value={made.format}
              onChange={(e) => change({ format: e.target.value as FormatId })}
            >
              {Object.entries(FORMATS).map(([id, f]) => (
                <option key={id} value={id}>
                  {f.label}
                </option>
              ))}
            </select>
          ) : (
            <div className="create-row">
              <select
                aria-label="Pixels"
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
              >
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s} px
                  </option>
                ))}
              </select>
              <select
                aria-label="Proportion"
                value={shape}
                onChange={(e) => setShape(e.target.value as keyof typeof SHAPES)}
              >
                <option value="square">Square</option>
                <option value="landscape">Landscape</option>
                <option value="portrait">Portrait</option>
              </select>
            </div>
          )}
        </div>

        <div className="create-actions">
          {message ? (
            <p className="field-error" role="alert">
              {message}
            </p>
          ) : null}
          {busy ? (
            <div className="create-row">
              <progress value={progress} max={1} aria-label="Painting" />
              <Button onPress={() => abort.current?.abort()}>Cancel</Button>
            </div>
          ) : onAsset ? (
            <Button
              variant="primary"
              onPress={() => void act((asset) => onAsset(asset, [addOp(asset)]))}
            >
              Use
            </Button>
          ) : (
            <>
              {canUpdate ? (
                <Button variant="primary" onPress={() => void update()}>
                  Update
                </Button>
              ) : null}
              <Button
                variant={canUpdate ? "default" : "primary"}
                onPress={() => void act((asset) => place(store, asset))}
              >
                Place
              </Button>
              <div className="create-row">
                <Button
                  onPress={() =>
                    void act((asset) =>
                      asBackground(store, asset, gen.kind === "raster" && gen.tileable),
                    )
                  }
                >
                  As background
                </Button>
                <Button onPress={() => void act((asset) => keep(store, asset))}>
                  Keep in Assets
                </Button>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
