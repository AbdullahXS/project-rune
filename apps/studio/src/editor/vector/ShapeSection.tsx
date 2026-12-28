/** A shape on the page: its form, colours and line, without opening the shape editor. */
import type { LiveShape, RuneNode, VectorAsset, VectorNode } from "@rune/document";
import { fitAsset, liveOf, withLive } from "@rune/graphics";
import { PenTool } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Button } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { onlyNode } from "../canvas/live-shape.ts";
import { assetOps } from "../canvas/shape-ops.ts";
import { PanelSection, Row } from "../controls/index.tsx";
import { StyleContext, type StyleCtx } from "../inspector/style-context.tsx";
import "../inspector/inspector.css";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Amount } from "./Amount.tsx";
import { colorOf } from "./Artwork.tsx";
import { BrushSection } from "./BrushSection.tsx";
import { expandLine } from "./expand.ts";
import { framed, placementOf } from "./frame.ts";
import {
  isOpen,
  type Leaf,
  paintedOf,
  type Repeat,
  type StylePatch,
  selectionBounds,
  setRepeat,
  setStyle,
} from "./model.ts";
import { ArtPreview, Choice } from "./Preview.tsx";
import { LiveFields, PaintButton, RepeatFields, StrokeFields } from "./ShapeFields.tsx";
import "./vector.css";

const PatternDialog = lazy(() => import("./PatternDialog.tsx"));

const TITLES: Record<LiveShape["kind"], string> = {
  rect: "Corners",
  ellipse: "Arc",
  polygon: "Polygon",
  star: "Star",
  arrow: "Arrow",
  bubble: "Speech bubble",
};

type Look = [string, LiveShape];

/** The same shape in other well-chosen numbers. */
function looksOf(live: LiveShape): Look[] {
  const small = Math.min(live.width, live.height);
  switch (live.kind) {
    case "rect": {
      const all = (r: number, corner?: "cut" | "scoop"): LiveShape => {
        const { corner: _, ...rest } = live;
        return { ...rest, corners: [r, r, r, r], ...(corner && { corner }) };
      };
      const r = Math.round(small * 0.18);
      return [
        ["Sharp", all(0)],
        ["Soft", all(r)],
        ["Pill", all(small / 2)],
        ["Cut", all(r, "cut")],
        ["Scooped", all(r, "scoop")],
        ["Leaf", { ...all(0), corners: [small / 2, 0, small / 2, 0] } as LiveShape],
      ];
    }
    case "ellipse":
      return [
        ["Whole", { ...live, start: 0, sweep: 360, inner: 0 }],
        ["Ring", { ...live, start: 0, sweep: 360, inner: 0.7 }],
        ["Half", { ...live, start: -90, sweep: 180, inner: 0 }],
        ["Pie", { ...live, start: 0, sweep: 270, inner: 0 }],
        ["Gauge", { ...live, start: -135, sweep: 270, inner: 0.75 }],
        ["Slice", { ...live, start: 0, sweep: 60, inner: 0 }],
      ];
    case "polygon":
      return [3, 4, 5, 6, 8, 12].map((sides) => [
        ["Triangle", "Diamond", "Pentagon", "Hexagon", "Octagon", "Twelve"][
          [3, 4, 5, 6, 8, 12].indexOf(sides)
        ] as string,
        { ...live, sides },
      ]);
    case "star":
      return [
        ["Classic", { ...live, points: 5, depth: 0.55, round: 0 }],
        ["Soft", { ...live, points: 5, depth: 0.45, round: 0.5 }],
        ["Sparkle", { ...live, points: 4, depth: 0.72, round: 0.1 }],
        ["Badge", { ...live, points: 16, depth: 0.16, round: 0 }],
        ["Flower", { ...live, points: 8, depth: 0.35, round: 1 }],
        ["Burst", { ...live, points: 24, depth: 0.4, round: 0 }],
      ];
    case "arrow": {
      const { double: _, ...one } = live;
      return [
        ["Slim", { ...one, head: 0.3, thickness: 0.2 }],
        ["Bold", { ...one, head: 0.45, thickness: 0.6 }],
        ["Both ends", { ...one, head: 0.25, thickness: 0.4, double: true }],
      ];
    }
    case "bubble":
      return [
        ["Left", { ...live, side: "bottom", at: 0.12 }],
        ["Middle", { ...live, side: "bottom", at: 0.5 }],
        ["Right", { ...live, side: "bottom", at: 0.88 }],
        ["Above", { ...live, side: "top", at: 0.12 }],
        ["Round", { ...live, radius: small / 2 }],
        ["Square", { ...live, radius: 0 }],
      ];
  }
}

const near = (a: unknown, b: unknown): boolean =>
  typeof a === "number" && typeof b === "number"
    ? Math.abs(a - b) < 0.02
    : Array.isArray(a) && Array.isArray(b)
      ? a.every((v, i) => near(v, b[i]))
      : a === b;
const sameLive = (a: LiveShape, b: LiveShape) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    near(a[key as never], b[key as never]),
  );

/** One word-labelled feel for the shape's main number. */
function feel(live: LiveShape): {
  name: string;
  ends: [string, string];
  value: number;
  set(n: number): LiveShape;
} | null {
  if (live.kind === "rect") {
    const most = Math.min(live.width, live.height) / 2 || 1;
    return {
      name: "Corners",
      ends: ["Sharp", "Round"],
      value: (Math.max(...live.corners) / most) * 100,
      set: (n) => {
        const r = Math.round(((n / 100) * most + Number.EPSILON) * 10) / 10;
        return { ...live, corners: [r, r, r, r] };
      },
    };
  }
  if (live.kind === "polygon" || live.kind === "star") {
    return {
      name: "Corners",
      ends: ["Sharp", "Soft"],
      value: live.round * 100,
      set: (n) => ({ ...live, round: n / 100 }),
    };
  }
  if (live.kind === "ellipse") {
    return {
      name: "Hole",
      ends: ["Filled", "Thin ring"],
      value: live.inner * 100,
      set: (n) => ({ ...live, inner: Math.min(0.97, n / 100) }),
    };
  }
  if (live.kind === "bubble") {
    return {
      name: "Tail",
      ends: ["Short", "Long"],
      value: (live.tail / 0.6) * 100,
      set: (n) => ({ ...live, tail: (n / 100) * 0.6 }),
    };
  }
  return {
    name: "Arrow",
    ends: ["Slim", "Bold"],
    value: live.thickness * 100,
    set: (n) => ({ ...live, thickness: Math.max(0.05, n / 100) }),
  };
}

/** An ordinary line, whatever was set before. */
const PLAIN: StylePatch = {
  strokeDash: undefined,
  strokeTaper: undefined,
  strokeProfile: undefined,
  brush: undefined,
};
const LINES: [string, (unit: number) => StylePatch][] = [
  ["None", () => ({ stroke: "none" })],
  ["Fine", (u) => ({ ...PLAIN, strokeWidth: u })],
  ["Bold", (u) => ({ ...PLAIN, strokeWidth: u * 4 })],
  ["Dashed", (u) => ({ ...PLAIN, strokeWidth: u * 2, strokeDash: [u * 6, u * 5] })],
  [
    "Dotted",
    (u) => ({ ...PLAIN, strokeWidth: u * 3, strokeDash: [0, u * 6], strokeLinecap: "round" }),
  ],
  ["Brush", (u) => ({ ...PLAIN, strokeWidth: u * 5, strokeTaper: { start: 0, end: 0 } })],
];

export default function ShapeSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const mode = useEditor((s) => s.mode);
  const [pattern, setPattern] = useState(false);
  const assetId = node.type === "vector" || node.type === "icon" ? node.props.assetId : null;
  const raw = assetId ? doc.assets[assetId] : undefined;
  // Technical drawings have a section of their own.
  if (raw?.kind !== "vector" || raw.rootIds.length === 0 || raw.drafting) return null;
  const { dna } = doc;
  const box = getBridge(store)?.box(node.id) ?? null;
  // In the panel one unit is one pixel, whatever the shape was drawn in.
  const asset =
    raw.origin === "drawn" && box && box.width > 0 && box.height > 0
      ? fitAsset(raw, box.width, box.height)
      : raw;
  const { scale } = placementOf(
    asset,
    box?.width || asset.viewBox[2],
    box?.height || asset.viewBox[3],
  );
  const group = asset.rootIds.length === 1 ? asset.nodes[asset.rootIds[0]!] : undefined;
  const only: Leaf | null =
    onlyNode(asset) ??
    // A repeated single shape still shows its own numbers.
    (group?.type === "group" && group.children.length === 1
      ? ((asset.nodes[group.children[0]!] as Leaf | undefined) ?? null)
      : null);
  const live = only ? liveOf(only) : null;
  const painted = asset.rootIds.flatMap((id) => paintedOf(asset, id));
  const first = painted[0];
  if (!first) return null;

  const save = (next: VectorAsset, label: string, key?: string, more: object[] = []) =>
    void store.getState().dispatch([...assetOps(doc, node.id, next), ...(more as never[])], {
      label,
      ...(key && { coalesceKey: `shape:${node.id}:${key}` }),
    });
  const withNode = (next: VectorNode): VectorAsset => ({
    ...asset,
    nodes: { ...asset.nodes, [next.id]: next },
  });
  const reshape = (next: LiveShape, label: string, key?: string) =>
    only && save(withNode(withLive(only, next)), label, key);
  const style = (patch: StylePatch, label: string, key?: string) =>
    save(setStyle(asset, asset.rootIds, patch), label, key);
  const setCopies = (repeat: Repeat | null, label: string, key?: string) => {
    const made = setRepeat(asset, asset.rootIds, repeat).asset;
    const grown = framed(doc, node.id, made, box);
    save(grown.asset, label, key, grown.ops);
  };
  const repeat = group?.type === "group" ? group.repeat : undefined;
  const contents = group?.type === "group" ? group.children : asset.rootIds;
  const size = selectionBounds(asset, contents) ?? { width: 100, height: 100 };

  const more = (
    <>
      <div className="sf-actions">
        <Button onPress={() => store.getState().editVector(raw.id)}>
          <PenTool size={14} strokeWidth={1.5} aria-hidden /> Edit points
        </Button>
        <Button onPress={() => setPattern(true)}>Make pattern</Button>
      </div>
      {pattern ? (
        <Suspense fallback={null}>
          <PatternDialog
            source={asset}
            name={asset.name}
            ratio={(box?.width || asset.viewBox[2]) / (box?.height || asset.viewBox[3])}
            onClose={() => setPattern(false)}
          />
        </Suspense>
      ) : null}
    </>
  );
  const context = { dna } as StyleCtx;

  if (mode === "guided") {
    const mood = live && feel(live);
    const colours = Object.entries(dna.color).slice(0, 8);
    const solid = first.stroke !== undefined && (first.fill === "none" || isOpen(first));
    const prop = solid ? "stroke" : "fill";
    const line = first.stroke === undefined || first.stroke === "none" ? null : first.stroke;
    const unit = 1 / scale;
    return (
      <StyleContext.Provider value={context}>
        {live ? (
          <PanelSection id="shape" title="Shape">
            {live ? (
              <div className="sf-looks" role="radiogroup" aria-label="Shape looks">
                {looksOf(live).map(([name, next]) => (
                  <Choice
                    key={name}
                    isOn={sameLive(live, next)}
                    onClick={() => reshape(next, `${name} shape`)}
                  >
                    <ArtPreview asset={withNode(withLive(only!, next))} />
                    {name}
                  </Choice>
                ))}
              </div>
            ) : null}
            {mood ? (
              <Amount
                label={mood.name}
                value={mood.value}
                min={0}
                max={100}
                ends={mood.ends}
                onChange={(n) => reshape(mood.set(n), "Change shape", "feel")}
              />
            ) : null}
          </PanelSection>
        ) : null}
        <PanelSection id="shape-colour" title="Colour">
          <div className="sf-swatches" role="radiogroup" aria-label="Shape colour">
            {colours.map(([key, c]) => {
              const paint = { token: `color.${key}` };
              const on = JSON.stringify(first[prop]) === JSON.stringify(paint);
              return (
                <Choice
                  key={key}
                  isOn={on && !first.fillGradient}
                  aria-label={key}
                  title={key}
                  style={{ background: c.value }}
                  onClick={() =>
                    style(
                      { [prop]: paint, ...(prop === "fill" && { fillGradient: undefined }) },
                      "Change colour",
                    )
                  }
                />
              );
            })}
            <PaintButton prop={prop} node={first} dna={dna} onStyle={style} />
          </div>
        </PanelSection>
        <PanelSection id="shape-line" title="Line">
          <div className="sf-looks" role="radiogroup" aria-label="Line looks">
            {LINES.filter(([name]) => !(solid && name === "None")).map(([name, patch]) => {
              const change = {
                ...(name !== "None" && {
                  stroke:
                    // A line in the colour of the fill could not be seen.
                    (JSON.stringify(line) === JSON.stringify(first.fill) ? null : line) ??
                    (first.fill && first.fill !== "none"
                      ? contrasting(dna, first)
                      : { token: `color.${colours[0]?.[0] ?? "accent"}` }),
                }),
                ...patch(unit),
              };
              const on =
                name === "None"
                  ? !line
                  : Boolean(line) &&
                    Object.entries(patch(unit)).every(
                      ([k, v]) => JSON.stringify(first[k as never]) === JSON.stringify(v),
                    );
              return (
                <Choice key={name} isOn={on} onClick={() => style(change, `${name} line`)}>
                  <ArtPreview asset={setStyle(asset, asset.rootIds, change)} />
                  {name}
                </Choice>
              );
            })}
          </div>
          {line ? (
            <Amount
              label="Weight"
              value={Math.min(24, (first.strokeWidth ?? 1) * scale)}
              min={0.5}
              max={24}
              step={0.5}
              ends={["Thin", "Heavy"]}
              onChange={(n) => style({ strokeWidth: n / scale }, "Line weight", "weight")}
            />
          ) : null}
          {more}
        </PanelSection>
      </StyleContext.Provider>
    );
  }

  return (
    <StyleContext.Provider value={context}>
      <PanelSection id="shape" title={live ? TITLES[live.kind] : "Shape"}>
        {live ? <LiveFields live={live} onChange={reshape} /> : null}
        <Row label="Fill">
          <PaintButton prop="fill" node={first} dna={dna} onStyle={style} />
        </Row>
        {more}
      </PanelSection>
      <PanelSection
        id="shape-line"
        title="Line"
        summary={first.stroke && first.stroke !== "none" ? `${first.strokeWidth ?? 1}` : "None"}
      >
        <StrokeFields
          node={first}
          dna={dna}
          open={painted.some(isOpen)}
          scale={scale}
          onStyle={style}
        />
      </PanelSection>
      <BrushSection
        id="shape-brush"
        node={first}
        asset={asset}
        assetId={raw.id}
        scale={scale}
        onStyle={style}
        onExpand={() => save(expandLine(asset, first.id), "Expand brush")}
      />
      <PanelSection id="shape-repeat" title="Repeat" startOpen={Boolean(repeat)}>
        <RepeatFields repeat={repeat} size={size} onChange={setCopies} />
      </PanelSection>
    </StyleContext.Provider>
  );
}

/** A project colour that stands out against the fill, so a new line can be seen. */
function contrasting(dna: Parameters<typeof colorOf>[0], node: VectorNode): { token: string } {
  const light = (hex: string) => {
    const n = Number.parseInt(hex.slice(1, 7).padEnd(6, "0"), 16);
    return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
  };
  const own = light(colorOf(dna, node.fill, "#000000"));
  const best = Object.entries(dna.color).sort(
    ([, a], [, b]) => Math.abs(light(b.value) - own) - Math.abs(light(a.value) - own),
  )[0];
  return { token: `color.${best?.[0] ?? "text"}` };
}
