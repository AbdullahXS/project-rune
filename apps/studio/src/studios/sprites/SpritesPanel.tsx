/** Sprites: frames on the left, the animation or the sheet, settings on the right. */
import type { ImageAsset } from "@rune/document";
import {
  animations,
  blank,
  cut,
  describeSheet,
  type Frame,
  findSprites,
  fromHex,
  gridCells,
  guessGrid,
  LIMITS,
  limitTo,
  PALETTES,
  type Pixels,
  readSheet,
  SHEET,
  type SheetOptions,
  type SheetStyle,
  takeFrames,
  toHex,
} from "@rune/sprites";
import { ArrowDown, ArrowUp, Copy, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Sheet } from "../../create/CreatePanel.tsx";
import { imageAsset } from "../../create/place.ts";
import { run } from "../../editor/commands.ts";
import { SliderField } from "../../editor/controls/index.tsx";
import "../../editor/controls/controls.css";
import { centrePlacement, insertNode } from "../../editor/insert.ts";
import { useEditor, useEditorStore } from "../../editor/store-context.tsx";
import { reportError } from "../../engine/errors.ts";
import { saveExport } from "../../exports/save.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import { Check, Choice, Notes, NumberInput, Pair, TextInput } from "../fields.tsx";
import { takeAsked } from "../open.ts";
import { DrawSettings, type Palette } from "./DrawSettings.tsx";
import { type Drawing, DrawView } from "./DrawView.tsx";
import { FrameView } from "./FrameView.tsx";
import { ACCEPT, framesFrom, pixelsOf } from "./files.ts";
import { animationOps, MAX_LAYERS, sheetOf, sheetOps } from "./model.ts";
import { type Made, makeAside } from "./sheet.ts";
import { paintOn } from "./view.ts";
import "./sprites.css";

type Slicing = "grid" | "shapes" | "whole";
interface Uncut {
  name: string;
  pixels: Pixels;
}
interface Step {
  frames: Frame[];
  index: number;
}
const TOOL_KEYS = { b: "pencil", e: "eraser", g: "fill", i: "pick" } as const;
const MOST_STEPS = 200;
const SKIN = { before: 2, after: 1 };
const bare = (name: string) => name.replace(/\.[a-z0-9]+$/i, "");

export default function SpritesPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const pickedIds = useEditor((s) => s.selected);
  const [editing] = useState(() => {
    const id = takeAsked("sprites")?.assetId;
    const asset = id ? store.getState().doc.assets[id] : undefined;
    return asset?.kind === "image" && asset.sheet ? { ...asset, sheet: asset.sheet } : null;
  });
  const [name, setName] = useState(editing?.name ?? "Sprites");
  const [frames, setFrames] = useState<Frame[]>([]);
  const [index, setIndex] = useState(0);
  const [uncut, setUncut] = useState<Uncut | null>(null);
  const [slicing, setSlicing] = useState<Slicing>("grid");
  const [cell, setCell] = useState({ w: 32, h: 32, edge: 0, gap: 0 });
  const [near, setNear] = useState(2);
  const [options, setOptions] = useState<SheetOptions>(SHEET);
  const [style, setStyle] = useState<SheetStyle>("names");
  const [shown, setShown] = useState<"frames" | "sheet">("frames");
  const [playing, setPlaying] = useState(false);
  const [skin, setSkin] = useState(true);
  const [grid, setGrid] = useState(true);
  const [made, setMade] = useState<(Made & { url: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [drawOn, setDrawOn] = useState(false);
  const [drawing, setDrawing] = useState<Drawing>({
    tool: "pencil",
    colour: fromHex("#111318"),
    size: 1,
    mirror: false,
  });
  const [palette, setPalette] = useState<Palette>({
    id: "sixteen",
    colours: PALETTES.find((p) => p.id === "sixteen")?.colours ?? [],
    only: false,
  });
  /** Steps of drawing. Frames that stayed the same are shared, so they cost little. */
  const [steps, setSteps] = useState<{ past: Step[]; future: Step[] }>({ past: [], future: [] });
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : reportError(error, "sprites").message);
    } finally {
      setBusy(false);
    }
  };
  const pictureOf = async (asset: ImageAsset, room?: number) => {
    const blob = await getPlatform().blobs.get(asset.storage.sha256);
    if (!blob) throw new Error(`The file of "${asset.name}" is missing.`);
    return pixelsOf(new Uint8Array(blob.bytes), room);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: read once, when the panel opens
  useEffect(() => {
    if (!editing) return;
    void attempt(async () => {
      setFrames(takeFrames(await pictureOf(editing), editing.sheet.frames));
    });
  }, []);

  const used = useMemo(
    () => frames.reduce((sum, f) => sum + f.pixels.width * f.pixels.height, 0),
    [frames],
  );
  const tags = useMemo(() => animations(frames.map((f) => f.name)), [frames]);
  const tag = tags.find((t) => index >= t.from && index <= t.to);

  const add = (more: Frame[]) => {
    if (frames.length + more.length > LIMITS.frames) {
      throw new Error(`A sheet can have ${LIMITS.frames} frames at most.`);
    }
    if (frames.length === 0 && more[0])
      setName((animations([more[0].name])[0]?.name ?? "Sprites").slice(0, 80));
    setFrames([...frames, ...more]);
  };
  /** One picture that looks like a sheet is offered for cutting; everything else are frames. */
  const take = (list: Frame[]) => {
    const [only] = list;
    const guess = list.length === 1 && only && frames.length === 0 ? guessGrid(only.pixels) : null;
    if (only && list.length === 1 && guess) {
      setCell(guess);
      setSlicing("grid");
      setUncut({ name: bare(only.name), pixels: only.pixels });
    } else add(list);
  };
  const open = (files: File[]) =>
    attempt(async () => {
      const json = files.find((f) => /\.json$/i.test(f.name));
      const pictures = files.filter((f) => f !== json);
      if (!json) return take(await framesFrom(pictures, used));
      if (json.size > LIMITS.json) throw new Error("The description is too large.");
      if (pictures.length !== 1) throw new Error("Choose the sheet and its JSON file together.");
      const sheet = readSheet(await json.text());
      const [whole] = await framesFrom(pictures, used);
      if (!whole) return;
      const cutOut = takeFrames(whole.pixels, sheet.frames);
      add(cutOut);
      setName(bare(whole.name).slice(0, 80));
    });

  const pickedAssets = useEditor((s) => s.doc.assets);
  const nodes = useEditor((s) => s.doc.nodes);
  const pickedPictures = pickedIds.flatMap((nodeId) => {
    const n = nodes[nodeId];
    const asset =
      n?.type === "image" && n.props.assetId ? pickedAssets[n.props.assetId] : undefined;
    return asset?.kind === "image" ? [asset] : [];
  });
  const fromSelection = () =>
    attempt(async () => {
      let room = LIMITS.pixels - used;
      const list: Frame[] = [];
      for (const asset of pickedPictures) {
        const pixels = await pictureOf(asset, room);
        room -= pixels.width * pixels.height;
        list.push({ name: asset.name, duration: 100, pixels });
      }
      take(list);
    });

  const cuts = useMemo(() => {
    if (!uncut) return [];
    const { width, height } = uncut.pixels;
    try {
      if (slicing === "whole") return [{ x: 0, y: 0, w: width, h: height }];
      return slicing === "grid" ? gridCells(uncut.pixels, cell) : findSprites(uncut.pixels, near);
    } catch {
      return [];
    }
  }, [uncut, slicing, cell, near]);
  const slice = () =>
    attempt(async () => {
      if (!uncut) return;
      const list = cuts.map((r, i) => ({
        name: cuts.length === 1 ? uncut.name : `${uncut.name.slice(0, 100)} ${i + 1}`,
        duration: 100,
        pixels: cut(uncut.pixels, r),
      }));
      add(list);
      setUncut(null);
    });
  const uncutFrame = useMemo(
    () => (uncut ? [{ name: uncut.name, duration: 100, pixels: uncut.pixels }] : []),
    [uncut],
  );

  // The sheet follows the frames and settings; a newer one ends the older.
  useEffect(() => {
    if (frames.length === 0) return setMade(null);
    const control = new AbortController();
    const wait = setTimeout(() => {
      makeAside({ frames, options }, control.signal).then(
        (next) => {
          setMessage("");
          setMade({ ...next, url: URL.createObjectURL(next.blob) });
        },
        (error: Error) => {
          if (error.name === "AbortError") return;
          setMade(null);
          setMessage(error.message);
        },
      );
    }, 120);
    return () => {
      clearTimeout(wait);
      control.abort();
    };
  }, [frames, options]);
  useEffect(
    () => () => {
      if (made) URL.revokeObjectURL(made.url);
    },
    [made],
  );

  const current = frames[index];
  const [from, to] = [tag?.from ?? 0, tag?.to ?? 0];
  useEffect(() => {
    if (!playing || !current) return;
    const next = setTimeout(() => setIndex(index >= to ? from : index + 1), current.duration);
    return () => clearTimeout(next);
  }, [playing, index, from, to, current]);

  /** Every change made while drawing can be taken back. */
  const step = (next: Frame[], at = index) => {
    setSteps(({ past }) => ({
      past: [...past, { frames, index }].slice(-MOST_STEPS),
      future: [],
    }));
    setFrames(next);
    setIndex(at);
  };
  const travel = (from: "past" | "future", to: "past" | "future") => {
    const goal = steps[from].at(-1);
    if (!goal) return null;
    return () => {
      setSteps({
        ...steps,
        [from]: steps[from].slice(0, -1),
        [to]: [...steps[to], { frames, index }],
      } as typeof steps);
      setFrames(goal.frames);
      setIndex(goal.index);
    };
  };
  const undoStep = travel("past", "future");
  const redoStep = travel("future", "past");
  /** After the current one: empty, or the same again. */
  const addFrame = (same: boolean) => {
    if (frames.length >= LIMITS.frames) {
      return setMessage(`A sheet can have ${LIMITS.frames} frames at most.`);
    }
    const from = current?.pixels ?? { width: cell.w, height: cell.h };
    if (used + from.width * from.height > LIMITS.pixels) {
      return setMessage("The frames are too large together.");
    }
    const base = animations([current?.name ?? "frame"])[0]?.name ?? "frame";
    const names = new Set(frames.map((f) => f.name));
    let n = frames.length + 1;
    while (names.has(`${base} ${n}`)) n++;
    const made: Frame = {
      name: `${base} ${n}`,
      duration: current?.duration ?? 100,
      pixels: same && current ? current.pixels : blank(from.width, from.height),
    };
    const at = frames.length === 0 ? 0 : index + 1;
    step([...frames.slice(0, at), made, ...frames.slice(at)], at);
    setPlaying(false);
    setShown("frames");
  };
  const setFrame = (i: number, change: Partial<Frame>) =>
    setFrames(frames.map((f, k) => (k === i ? { ...f, ...change } : f)));
  const move = (by: 1 | -1) => {
    const list = [...frames];
    const [f] = list.splice(index, 1);
    if (!f) return;
    list.splice(index + by, 0, f);
    step(list, index + by);
  };
  const remove = () => {
    step(
      frames.filter((_, i) => i !== index),
      Math.max(0, Math.min(index, frames.length - 2)),
    );
  };

  const file = name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "sprites";
  const describe = (sheet: Made) =>
    describeSheet(
      {
        image: `${file}.png`,
        size: { w: sheet.width, h: sheet.height },
        frames: sheet.frames,
        animations: tags,
      },
      style,
      options.scale,
    );
  const save = (what: "png" | "json") =>
    attempt(async () => {
      if (!made) return;
      const blob =
        what === "png" ? made.blob : new Blob([describe(made)], { type: "application/json" });
      await saveExport(blob, `${file}.${what}`, { doc: store.getState().doc });
    });
  const keep = (onPage: boolean) =>
    attempt(async () => {
      if (!made) return;
      const asset = await imageAsset(made.blob, name || "Sprites", made);
      const ops = sheetOps(
        asset,
        sheetOf(made.frames, tags),
        onPage ? undefined : (editing ?? undefined),
      );
      if (!onPage) {
        if (run(store, ops, editing ? "Update sprites" : "Add sprites")) onClose();
        return;
      }
      const at = centrePlacement(store, "rectangle", undefined);
      const size = { w: made.width, h: made.height };
      const centre = { x: at.at.x + 80 - size.w / 2, y: at.at.y + 60 - size.h / 2 };
      const label = `Sprite sheet with ${frames.length} frames`;
      const put = { assetId: asset.id, assetOps: ops, label };
      if (insertNode(store, "image", { ...at, at: centre, size }, put)) onClose();
      else setMessage("It could not be put there.");
    });
  const animate = () =>
    attempt(async () => {
      const part = tag ? frames.slice(tag.from, tag.to + 1) : frames;
      if (part.length > MAX_LAYERS) {
        throw new Error(`An animation can have ${MAX_LAYERS} frames at most.`);
      }
      const { ops, compositionId } = await animationOps(
        tag && tags.length > 1 ? tag.name : name,
        part,
        async (f) => {
          const { width, height, data } = f.pixels;
          const canvas = new OffscreenCanvas(width, height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("The browser could not create a drawing surface.");
          const image = context.createImageData(width, height);
          image.data.set(data);
          context.putImageData(image, 0, 0);
          const blob = await canvas.convertToBlob({ type: "image/png" });
          return imageAsset(blob, f.name || "frame", f.pixels);
        },
      );
      if (run(store, ops, "Add sprite animation")) {
        onClose();
        store.getState().openComposition(compositionId);
      }
    });

  const set = (next: Partial<SheetOptions>) => setOptions({ ...options, ...next });
  const ready = made && !uncut && !busy;
  return (
    <Sheet title="Sprites" onClose={onClose}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only listens to the keys of its fields */}
      <div
        className="studio"
        onKeyDown={(e) => {
          const typing = (e.target as HTMLElement).matches("input:not([type=radio]), textarea");
          if (!drawOn || typing) return;
          const key = e.key.toLowerCase();
          if (e.ctrlKey || e.metaKey) {
            const back = key === "z" && !e.shiftKey;
            if (!back && key !== "y" && key !== "z") return;
            (back ? undoStep : redoStep)?.();
          } else if (!e.altKey && key in TOOL_KEYS) {
            setDrawing({ ...drawing, tool: TOOL_KEYS[key as keyof typeof TOOL_KEYS] });
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <section className="st-side sp-side" aria-label="Frames">
          <input
            ref={input}
            id={id}
            type="file"
            multiple
            hidden
            aria-label="Pictures, or a sheet with its JSON file"
            accept={[...ACCEPT, ".json", "application/json"].join(",")}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length > 0) void open(files);
            }}
          />
          <div className="st-row">
            <Button isDisabled={busy} onPress={() => input.current?.click()}>
              Open pictures
            </Button>
            {pickedPictures.length > 0 ? (
              <Button isDisabled={busy} onPress={() => void fromSelection()}>
                Use selected ({pickedPictures.length})
              </Button>
            ) : null}
          </div>
          {frames.length === 0 && !uncut ? (
            <p className="sp-hint">
              Frames as single pictures, a sheet to cut, or a sheet with its JSON file.
            </p>
          ) : null}
          {frames.length === 0 && !uncut ? (
            <div className="st-side sp-new">
              <h3>Or draw them</h3>
              <Pair>
                {(["w", "h"] as const).map((key) => (
                  <NumberInput
                    key={key}
                    label={key === "w" ? "Width" : "Height"}
                    unit="px"
                    min={1}
                    max={512}
                    value={cell[key]}
                    onChange={(v) => v !== undefined && setCell({ ...cell, [key]: Math.round(v) })}
                  />
                ))}
              </Pair>
              <Button
                onPress={() => {
                  addFrame(false);
                  setDrawOn(true);
                }}
              >
                <Pencil size={16} strokeWidth={1.5} aria-hidden /> New frame
              </Button>
            </div>
          ) : null}
          <ol className="sp-list" aria-label="Frames">
            {frames.map((f, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: frames have no identity but their place
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={i === index}
                  onClick={() => {
                    setPlaying(false);
                    setIndex(i);
                  }}
                >
                  <Thumb pixels={f.pixels} />
                  <span>{f.name}</span>
                  <span>{f.duration} ms</span>
                </button>
              </li>
            ))}
          </ol>
        </section>

        <div className="st-stage">
          {uncut ? (
            <div className="sp-cut">
              <FrameView
                frames={uncutFrame}
                index={0}
                skin={null}
                grid={false}
                label="Sheet to cut"
              />
              <Cuts pixels={uncut.pixels} cuts={cuts} />
            </div>
          ) : (
            <>
              <div className="st-row sp-view">
                <Segmented
                  label="View"
                  value={shown}
                  onChange={setShown}
                  options={[
                    { id: "frames", label: "Frames" },
                    { id: "sheet", label: "Sheet" },
                  ]}
                />
                {shown === "frames" ? (
                  <>
                    <IconButton
                      icon={playing ? Pause : Play}
                      label={playing ? "Pause" : "Play"}
                      isDisabled={frames.length < 2}
                      onPress={() => setPlaying(!playing)}
                    />
                    <Check label="Onion skin" value={skin} onChange={setSkin} />
                    <Check label="Pixel grid" value={grid} onChange={setGrid} />
                    {current ? (
                      <Button
                        aria-pressed={drawOn}
                        variant={drawOn ? "primary" : "default"}
                        onPress={() => {
                          setPlaying(false);
                          setDrawOn(!drawOn);
                        }}
                      >
                        <Pencil size={16} strokeWidth={1.5} aria-hidden />
                        {drawOn ? "Done" : "Edit frame"}
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </div>
              {shown === "frames" && drawOn && current && !playing ? (
                <DrawView
                  key={`${current.pixels.width}x${current.pixels.height}`}
                  frames={frames}
                  index={index}
                  skin={skin ? SKIN : null}
                  grid={grid}
                  drawing={drawing}
                  onDraw={(pixels) =>
                    step(frames.map((f, i) => (i === index ? { ...f, pixels } : f)))
                  }
                  onPick={(colour) => {
                    const known = palette.colours.includes(toHex(colour));
                    if (!palette.only || known) setDrawing({ ...drawing, colour, tool: "pencil" });
                  }}
                  label={`Frame ${index + 1}, ${current.name}`}
                />
              ) : shown === "frames" ? (
                <FrameView
                  frames={frames}
                  index={index}
                  skin={skin && !playing ? SKIN : null}
                  grid={grid}
                  label={current ? `Frame ${index + 1}, ${current.name}` : "No frame"}
                />
              ) : (
                <figure className="st-picture sp-sheet">
                  {made ? <img src={made.url} alt={`Sheet with ${frames.length} frames`} /> : null}
                </figure>
              )}
            </>
          )}
        </div>

        <aside className="st-end" aria-label="Settings">
          <div className="st-side">
            {uncut ? (
              <>
                <h3>Cut the sheet</h3>
                <Choice<Slicing>
                  label="How"
                  value={slicing}
                  options={[
                    ["grid", "Cells of one size"],
                    ["shapes", "Separate shapes"],
                    ["whole", "Not at all: it is one frame"],
                  ]}
                  onChange={setSlicing}
                />
                {slicing === "grid" ? (
                  <Pair>
                    {(
                      [
                        ["w", "Width", 1],
                        ["h", "Height", 1],
                        ["edge", "Edge", 0],
                        ["gap", "Between", 0],
                      ] as const
                    ).map(([key, label, min]) => (
                      <NumberInput
                        key={key}
                        label={label}
                        unit="px"
                        min={min}
                        max={LIMITS.side}
                        value={cell[key]}
                        onChange={(v) =>
                          v !== undefined && setCell({ ...cell, [key]: Math.round(v) })
                        }
                      />
                    ))}
                  </Pair>
                ) : null}
                {slicing === "shapes" ? (
                  <SliderField
                    label="Join parts within"
                    value={near}
                    min={1}
                    max={32}
                    onChange={setNear}
                  />
                ) : null}
                <p className="sp-hint" role="status">
                  {cuts.length} {cuts.length === 1 ? "frame" : "frames"}
                </p>
              </>
            ) : (
              <>
                {drawOn && current ? (
                  <DrawSettings
                    drawing={drawing}
                    onChange={setDrawing}
                    palette={palette}
                    onPalette={setPalette}
                    frames={frames}
                    onMatch={() =>
                      step(
                        frames.map((f) => ({ ...f, pixels: limitTo(f.pixels, palette.colours) })),
                      )
                    }
                    undo={undoStep}
                    redo={redoStep}
                  />
                ) : (
                  <TextInput label="Name" value={name} max={80} onChange={setName} />
                )}
                {current ? (
                  <>
                    <h3>Frame {index + 1}</h3>
                    <TextInput
                      label="Name of the frame"
                      value={current.name}
                      onChange={(v) => setFrame(index, { name: v })}
                    />
                    <NumberInput
                      label="Time"
                      unit="ms"
                      min={1}
                      max={60000}
                      step={10}
                      value={current.duration}
                      onChange={(v) => v && setFrame(index, { duration: Math.round(v) })}
                    />
                    <div className="st-row">
                      <IconButton
                        icon={ArrowUp}
                        label="Earlier"
                        isDisabled={index === 0}
                        onPress={() => move(-1)}
                      />
                      <IconButton
                        icon={ArrowDown}
                        label="Later"
                        isDisabled={index >= frames.length - 1}
                        onPress={() => move(1)}
                      />
                      <IconButton
                        icon={Plus}
                        label="New empty frame"
                        onPress={() => addFrame(false)}
                      />
                      <IconButton
                        icon={Copy}
                        label="Duplicate frame"
                        onPress={() => addFrame(true)}
                      />
                      <IconButton icon={Trash2} label="Delete frame" onPress={remove} />
                      <Button
                        onPress={() =>
                          setFrames(frames.map((f) => ({ ...f, duration: current.duration })))
                        }
                      >
                        Time for all
                      </Button>
                    </div>
                  </>
                ) : null}
                <h3>Sheet</h3>
                {made ? (
                  <p className="sp-hint" role="status">
                    {made.width} × {made.height} px, {Math.round(made.filled * 100)}% filled
                  </p>
                ) : null}
                <Pair>
                  <Choice
                    label="Largest side"
                    value={String(options.side)}
                    options={["256", "512", "1024", "2048", "4096", "8192"].map(
                      (v) => [v, v] as const,
                    )}
                    onChange={(v) => set({ side: Number(v) })}
                  />
                  <Choice
                    label="Size"
                    value={String(options.scale)}
                    options={["1", "2", "3", "4", "8"].map((v) => [v, `${v}×`] as const)}
                    onChange={(v) => set({ scale: Number(v) })}
                  />
                  <NumberInput
                    label="Between"
                    unit="px"
                    min={0}
                    max={64}
                    value={options.gap}
                    onChange={(v) => v !== undefined && set({ gap: Math.round(v) })}
                  />
                  <NumberInput
                    label="Repeat edges"
                    unit="px"
                    min={0}
                    max={16}
                    value={options.extrude}
                    onChange={(v) => v !== undefined && set({ extrude: Math.round(v) })}
                  />
                </Pair>
                <Check
                  label="Cut empty borders"
                  value={options.trim}
                  onChange={(trim) => set({ trim })}
                />
                <Check
                  label="Equal frames once"
                  value={options.merge}
                  onChange={(merge) => set({ merge })}
                />
                <Check
                  label="Turn frames to fit"
                  value={options.turn}
                  onChange={(turn) => set({ turn })}
                />
                <Check
                  label="Sides as powers of two"
                  value={options.power}
                  onChange={(power) => set({ power })}
                />
                <Choice<SheetStyle>
                  label="Frames in the JSON file"
                  value={style}
                  options={[
                    ["names", "By name (Phaser, PixiJS)"],
                    ["list", "As a list"],
                  ]}
                  onChange={setStyle}
                />
              </>
            )}
          </div>
          <div className="st-actions">
            <Notes list={message ? [message] : []} />
            {uncut ? (
              <div className="st-row">
                <Button
                  variant="primary"
                  isDisabled={cuts.length === 0}
                  onPress={() => void slice()}
                >
                  Cut
                </Button>
                <Button onPress={() => setUncut(null)}>Cancel</Button>
              </div>
            ) : (
              <>
                <div className="st-row">
                  <Button variant="primary" isDisabled={!ready} onPress={() => void keep(false)}>
                    {editing ? "Update" : "Keep in Assets"}
                  </Button>
                  <Button isDisabled={!ready} onPress={() => void keep(true)}>
                    Place
                  </Button>
                </div>
                <div className="st-row">
                  <Button isDisabled={!ready} onPress={() => void save("png")}>
                    Save PNG
                  </Button>
                  <Button isDisabled={!ready} onPress={() => void save("json")}>
                    Save JSON
                  </Button>
                </div>
                <Button isDisabled={!ready} onPress={() => void animate()}>
                  Make an animation
                </Button>
              </>
            )}
          </div>
        </aside>
      </div>
    </Sheet>
  );
}

function Thumb({ pixels }: { pixels: Pixels }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => paintOn(canvas.current, pixels), [pixels]);
  return <canvas ref={canvas} aria-hidden />;
}

/** Frames of the places that will be cut out. */
function Cuts({
  pixels,
  cuts,
}: {
  pixels: Pixels;
  cuts: { x: number; y: number; w: number; h: number }[];
}) {
  return (
    <svg viewBox={`0 0 ${pixels.width} ${pixels.height}`} aria-hidden="true">
      {cuts.map((r) => (
        <rect
          key={`${r.x} ${r.y}`}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}
