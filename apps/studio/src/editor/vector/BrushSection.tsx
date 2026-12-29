/** What a line is drawn with: a flat pen, or a motif scattered, bent or repeated along it. */
import type { Brush, VectorAsset, VectorNode } from "@rune/document";
import { Shuffle } from "lucide-react";
import { useMemo, useState } from "react";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { IconAction, PanelSection, PopoverButton, Row } from "../controls/index.tsx";
import { useEditor } from "../store-context.tsx";
import { Amount } from "./Amount.tsx";
import {
  type BrushKind,
  basicMotifs,
  type MotifBrush,
  type MotifChoice,
  motifAsset,
  newBrush,
  ownMotifs,
} from "./brushes.ts";
import { hasLine } from "./line-widths.ts";
import type { StylePatch } from "./model.ts";
import { ArtPreview, Choice } from "./Preview.tsx";
import { READY_BRUSHES, readyName } from "./ready-brushes.ts";
import "./lines.css";

type Style = (patch: StylePatch, label: string, key?: string) => void;
const KINDS: [BrushKind | "none", string][] = [
  ["none", "None"],
  ["pen", "Pen"],
  ["scatter", "Scatter"],
  ["art", "Stretch"],
  ["pattern", "Repeat"],
];

/** The same small wave for every kind, drawn by the brush itself. */
const sample = (brush: Brush | undefined): VectorAsset => ({
  id: "a_sample001",
  kind: "vector",
  name: "Sample",
  viewBox: [0, 0, 60, 28],
  nodes: {
    v_sample01: {
      id: "v_sample01",
      type: "path",
      d: "M6 20C20 0 38 30 54 8",
      fill: "none",
      stroke: { token: "color.text" },
      strokeWidth: brush ? 9 : 2,
      ...(brush && { brush }),
    },
  },
  rootIds: ["v_sample01"],
  origin: "generated",
});

export function BrushSection({
  id,
  node,
  asset,
  assetId,
  scale = 1,
  onStyle,
  onExpand,
}: {
  id: string;
  node: VectorNode;
  asset: VectorAsset;
  /** The drawing in the project, so that it is not offered as a motif for itself. */
  assetId: string;
  /** Pixels per artwork unit. */
  scale?: number;
  onStyle: Style;
  onExpand: () => void;
}) {
  if (!hasLine(node)) return null;
  const { brush } = node;
  const fallback = basicMotifs()[0] as MotifChoice;
  const take = (ready: Brush) => {
    const least = (ready.kind === "pen" ? 8 : 20) / scale;
    const width = node.strokeWidth ?? 1;
    onStyle({ brush: ready, ...(width < least && { strokeWidth: least }) }, "Choose brush");
  };
  const choose = (kind: BrushKind | "none") => {
    if (kind === (brush?.kind ?? "none")) return;
    if (kind === "none") return onStyle({ brush: undefined }, "Remove brush");
    // A motif as thin as an ordinary line could not be recognised.
    const least = (kind === "pen" ? 8 : 20) / scale;
    const width = node.strokeWidth ?? 1;
    onStyle(
      {
        brush: newBrush(kind, brush, fallback),
        ...(!brush && width < least && { strokeWidth: least }),
      },
      "Choose brush",
    );
  };
  return (
    <PanelSection
      id={id}
      title="Brush"
      startOpen={Boolean(brush)}
      summary={KINDS.find((k) => k[0] === (brush?.kind ?? "none"))?.[1] ?? ""}
    >
      <div className="sf-looks br-kinds" role="radiogroup" aria-label="Brush">
        {KINDS.map(([kind, label]) => (
          <Choice key={kind} isOn={kind === (brush?.kind ?? "none")} onClick={() => choose(kind)}>
            <ArtPreview
              asset={sample(
                kind === "none"
                  ? undefined
                  : kind === brush?.kind
                    ? brush
                    : newBrush(kind, brush, fallback),
              )}
            />
            {label}
          </Choice>
        ))}
      </div>
      <Ready brush={brush} onPick={take} />
      {brush ? (
        <>
          {brush.kind === "pen" ? (
            <PenFields brush={brush} onStyle={onStyle} />
          ) : (
            <MotifFields
              brush={brush}
              node={node}
              asset={asset}
              assetId={assetId}
              onStyle={onStyle}
            />
          )}
          <p className="sf-note">
            {brush.kind === "pen"
              ? "The pen shapes ends and corners. No arrowheads."
              : "Without dashes, caps, corners and arrowheads."}
          </p>
          <Button onPress={onExpand}>Expand to shapes</Button>
        </>
      ) : null}
    </PanelSection>
  );
}

function PenFields({ brush, onStyle }: { brush: Extract<Brush, { kind: "pen" }>; onStyle: Style }) {
  return (
    <>
      <Amount
        label="Pen angle"
        value={brush.angle}
        min={-90}
        max={90}
        limits={[-360, 360]}
        unit="°"
        neutral={45}
        onChange={(angle) => onStyle({ brush: { ...brush, angle } }, "Pen angle", "pen-angle")}
      />
      <Amount
        label="Roundness"
        value={Math.round(brush.flat * 100)}
        min={1}
        max={100}
        unit="%"
        neutral={20}
        onChange={(v) => onStyle({ brush: { ...brush, flat: v / 100 } }, "Pen shape", "pen-flat")}
      />
    </>
  );
}

function MotifFields({
  brush,
  node,
  asset,
  assetId,
  onStyle,
}: {
  brush: MotifBrush;
  node: VectorNode;
  asset: VectorAsset;
  assetId: string;
  onStyle: Style;
}) {
  const set = (patch: object, label: string, key?: string) =>
    onStyle({ brush: { ...brush, ...patch } as Brush }, label, key);
  const share = (label: string, name: string, value: number) => (
    <Amount
      label={label}
      value={Math.round(value * 100)}
      min={0}
      max={100}
      unit="%"
      neutral={0}
      onChange={(v) => set({ [name]: v / 100 }, "Change brush", name)}
    />
  );
  return (
    <>
      <PopoverButton
        label="Motif"
        button={
          <>
            <span className="br-motif">
              <ArtPreview asset={motifAsset(brush.motif, brush.tint ? node.stroke : undefined)} />
            </span>
            <span className="sf-paint-name">Motif</span>
          </>
        }
      >
        <MotifPicker
          asset={asset}
          assetId={assetId}
          except={node.id}
          onPick={(choice) =>
            set(
              { motif: choice.motif, tint: choice.key.startsWith("basic:") || undefined },
              "Choose motif",
            )
          }
        />
      </PopoverButton>
      <Segmented
        label="Motif colours"
        value={brush.tint ? "line" : "own"}
        options={[
          { id: "own", label: "Its colours" },
          { id: "line", label: "Line colour" },
        ]}
        onChange={(v) => set({ tint: v === "line" || undefined }, "Motif colours")}
      />
      {brush.kind === "scatter" ? (
        <>
          <Amount
            label="Spacing"
            value={Math.round(brush.spacing * 100)}
            min={10}
            max={400}
            limits={[5, 2000]}
            unit="%"
            neutral={140}
            onChange={(v) => set({ spacing: v / 100 }, "Change brush", "spacing")}
          />
          <Amount
            label="Scatter"
            value={Math.round(brush.spread * 100)}
            min={0}
            max={400}
            limits={[0, 2000]}
            unit="%"
            neutral={0}
            onChange={(v) => set({ spread: v / 100 }, "Change brush", "spread")}
          />
          <Amount
            label="Turn"
            value={brush.turn}
            min={-180}
            max={180}
            limits={[-360, 360]}
            unit="°"
            neutral={0}
            onChange={(turn) => set({ turn }, "Change brush", "turn")}
          />
          <Segmented
            label="Direction"
            value={brush.follow ? "line" : "page"}
            options={[
              { id: "line", label: "Follow line" },
              { id: "page", label: "Keep upright" },
            ]}
            onChange={(v) => set({ follow: v === "line" }, "Change brush")}
          />
          {share("Vary size", "varySize", brush.varySize)}
          {share("Vary spacing", "varySpacing", brush.varySpacing)}
          {share("Vary turn", "varyTurn", brush.varyTurn)}
          <div className="sf-icons">
            <IconAction
              label="Shuffle"
              icon={Shuffle}
              onPress={() => set({ seed: (brush.seed * 7 + 13) % 1000000 }, "Shuffle brush")}
            />
          </div>
        </>
      ) : (
        <>
          {brush.kind === "pattern" ? (
            <Amount
              label="Gap"
              value={Math.round(brush.gap * 100)}
              min={0}
              max={300}
              limits={[0, 2000]}
              unit="%"
              neutral={0}
              onChange={(v) => set({ gap: v / 100 }, "Change brush", "gap")}
            />
          ) : null}
          <Row>
            {(["flipX", "flipY"] as const).map((flip) => (
              <label key={flip} className="sf-check">
                <input
                  type="checkbox"
                  checked={brush[flip] ?? false}
                  onChange={(e) => set({ [flip]: e.target.checked || undefined }, "Flip motif")}
                />
                {flip === "flipX" ? "Flip along" : "Flip across"}
              </label>
            ))}
          </Row>
        </>
      )}
    </>
  );
}

/** Finished brushes, each drawn by itself. */
function Ready({ brush, onPick }: { brush: Brush | undefined; onPick: (b: Brush) => void }) {
  const now = brush && readyName(brush);
  const [open, setOpen] = useState(false);
  return (
    <details className="br-ready" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{now ? `Ready brushes · ${now}` : "Ready brushes"}</summary>
      {open ? (
        <div className="sf-looks br-kinds" role="radiogroup" aria-label="Ready brushes">
          {READY_BRUSHES.map((b) => (
            <Choice key={b.name} isOn={b.name === now} onClick={() => onPick(b.brush)}>
              <ArtPreview asset={sample(b.brush)} />
              {b.name}
            </Choice>
          ))}
        </div>
      ) : null}
    </details>
  );
}

function MotifPicker({
  asset,
  assetId,
  except,
  onPick,
}: {
  asset: VectorAsset;
  assetId: string;
  except: string;
  onPick: (choice: MotifChoice) => void;
}) {
  const assets = useEditor((s) => s.doc.assets);
  const groups = useMemo(() => {
    const { [assetId]: _own, ...others } = assets;
    const own = ownMotifs(asset, others, [except]);
    const all: [string, MotifChoice[]][] = [
      ["In this drawing", own.here],
      ["In this project", own.project],
      ["Basic", basicMotifs()],
    ];
    return all.filter(([, list]) => list.length > 0);
  }, [asset, assetId, assets, except]);
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div className="br-picker">
      {groups.map(([title, list]) => (
        <section key={title} aria-label={title}>
          <h3>{title}</h3>
          <div className="br-motifs">
            {list.map((choice) => (
              <button
                key={choice.key}
                type="button"
                aria-label={choice.label}
                title={choice.label}
                aria-pressed={picked === choice.key}
                onClick={() => {
                  setPicked(choice.key);
                  onPick(choice);
                }}
              >
                <ArtPreview
                  asset={motifAsset(
                    choice.motif,
                    choice.key.startsWith("basic:") ? { token: "color.text" } : undefined,
                  )}
                />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
