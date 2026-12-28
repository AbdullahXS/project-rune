/** Properties, arrangement, colours and layers of the artwork being edited. */
import type { VectorAsset, VectorNode, VisualDNA } from "@rune/document";
import {
  alignPoints,
  bounds,
  listPaints,
  liveOf,
  mapPaintsToTokens,
  type PointMode,
  pointMode,
  replacePaint,
  rotation,
  type SubPath,
  scaling,
  setPointMode,
  translation,
  withLive,
} from "@rune/graphics";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Plus,
  Scissors,
  Spline,
  SplinePointer,
  Trash2,
  Waypoints,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import { Button } from "../../ui/primitives.tsx";
import { ColourPanel } from "../colour/ColourPanel.tsx";
import { IconAction, IconChoice, PanelSection, PopoverButton, Row } from "../controls/index.tsx";
import { StyleContext, type StyleCtx } from "../inspector/style-context.tsx";
import "../inspector/inspector.css";
import { useEditor } from "../store-context.tsx";
import { Amount } from "./Amount.tsx";
import { colorOf } from "./Artwork.tsx";
import { BlendSection } from "./BlendSection.tsx";
import { BrushSection } from "./BrushSection.tsx";
import { expandLine } from "./expand.ts";
import { KIND_NAMES, nodeLabel } from "./labels.ts";
import {
  alignNodes,
  asPath,
  childrenOf,
  convertToPath,
  distributeNodes,
  expandRepeat,
  isOpen,
  type Leaf,
  leavesOf,
  nodeBounds,
  type Paint,
  paintedOf,
  type Repeat,
  reorder,
  type StylePatch,
  selectionBounds,
  setRepeat,
  setStyle,
  toArtwork,
  transformNodes,
  withAnchors,
} from "./model.ts";
import { deletePoints, movePointsBy, type PointRef } from "./point-tools.ts";
import { Exact, LiveFields, PaintButton, RepeatFields, StrokeFields } from "./ShapeFields.tsx";

/** Changes that are felt from a slider and always start from the same original. */
export type AdjustKind = "round" | "offset" | "simplify" | "skewX" | "skewY";

export interface PanelProps {
  asset: VectorAsset;
  selected: string[];
  scopeId: string | null;
  points: PointRef[];
  subpaths: SubPath[];
  pathId: string | null;
  adjusted: (kind: AdjustKind) => number;
  onAdjust(kind: AdjustKind, value: number): void;
  onSelect(ids: string[], scope: string | null): void;
  onPoints(points: PointRef[]): void;
  commit(next: VectorAsset, label?: string, coalesce?: string): void;
  onEditPoints(): void;
  onSplit(): void;
  onAddPoint(): void;
  onJoinPoints: (() => void) | null;
  onOutline: (() => void) | null;
  onReverse: (() => void) | null;
  /** The section of the tool in hand, above the others. */
  lead?: React.ReactNode;
}

const ALIGN = [
  ["left", "Align left", AlignStartVertical],
  ["center", "Align centre", AlignCenterVertical],
  ["right", "Align right", AlignEndVertical],
  ["top", "Align top", AlignStartHorizontal],
  ["middle", "Align middle", AlignCenterHorizontal],
  ["bottom", "Align bottom", AlignEndHorizontal],
] as const;

/** Lets the inspector's colour field be used outside a node's style. */
const styleContext = (dna: VisualDNA) => ({ dna }) as StyleCtx;

const about = (c: { x: number; y: number }, m: Parameters<typeof transformNodes>[2]) =>
  [
    m[0],
    m[1],
    m[2],
    m[3],
    c.x - m[0] * c.x - m[2] * c.y + m[4],
    c.y - m[1] * c.x - m[3] * c.y + m[5],
  ] as Parameters<typeof transformNodes>[2];

function Arrange({ asset, selected, commit, adjusted, onAdjust }: PanelProps) {
  const [locked, setLocked] = useState(false);
  const box = selectionBounds(asset, selected);
  const node = selected.length === 1 ? asset.nodes[selected[0]!] : undefined;
  if (!box) return null;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const turned = node?.transform?.rotate ?? 0;
  const apply = (matrix: Parameters<typeof transformNodes>[2], label: string, key?: string) =>
    commit(transformNodes(asset, selected, matrix), label, key);
  const resize = (width: number, height: number, key: string) => {
    let sx = width / (box.width || 1);
    let sy = height / (box.height || 1);
    if (locked) sx = sy = key === "w" ? sx : sy;
    apply(about({ x: box.x, y: box.y }, scaling(sx, sy)), "Resize shape", key);
  };
  return (
    <PanelSection id="ve-arrange" title="Size and position">
      <Row>
        <Exact
          label="X"
          prefix="X"
          value={box.x}
          onCommit={(v) => apply(translation(v - box.x, 0), "Move shape", "x")}
        />
        <Exact
          label="Y"
          prefix="Y"
          value={box.y}
          onCommit={(v) => apply(translation(0, v - box.y), "Move shape", "y")}
        />
      </Row>
      <Row>
        <Exact
          label="Width"
          prefix="W"
          value={box.width}
          min={0.01}
          onCommit={(v) => resize(v, box.height, "w")}
        />
        <Exact
          label="Height"
          prefix="H"
          value={box.height}
          min={0.01}
          onCommit={(v) => resize(box.width, v, "h")}
        />
      </Row>
      <label className="sf-check">
        <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
        Keep proportions
      </label>
      <Row>
        <Exact
          label="Rotation"
          prefix="∠"
          unit="°"
          value={turned}
          onCommit={(v) => apply(about(centre, rotation(v - turned)), "Rotate shape", "turn")}
        />
        <Exact
          label="Slant across"
          prefix="⟋"
          unit="°"
          min={-80}
          max={80}
          value={adjusted("skewX")}
          onCommit={(v) => onAdjust("skewX", v)}
        />
        <Exact
          label="Slant down"
          prefix="⟍"
          unit="°"
          min={-80}
          max={80}
          value={adjusted("skewY")}
          onCommit={(v) => onAdjust("skewY", v)}
        />
      </Row>
      <div className="sf-icons">
        <IconAction
          label="Flip horizontally"
          icon={FlipVertical2}
          onPress={() => apply(about(centre, scaling(-1, 1)), "Flip shape")}
        />
        <IconAction
          label="Flip vertically"
          icon={FlipHorizontal2}
          onPress={() => apply(about(centre, scaling(1, -1)), "Flip shape")}
        />
        <IconAction
          label="Bring forward"
          hint="]"
          icon={ArrowUp}
          onPress={() => commit(reorder(asset, selected, "forward"), "Change order")}
        />
        <IconAction
          label="Send backward"
          hint="["
          icon={ArrowDown}
          onPress={() => commit(reorder(asset, selected, "backward"), "Change order")}
        />
        <IconAction
          label="Space evenly across"
          icon={AlignHorizontalDistributeCenter}
          isDisabled={selected.length < 3}
          onPress={() => commit(distributeNodes(asset, selected, "horizontal"), "Distribute")}
        />
        <IconAction
          label="Space evenly down"
          icon={AlignVerticalDistributeCenter}
          isDisabled={selected.length < 3}
          onPress={() => commit(distributeNodes(asset, selected, "vertical"), "Distribute")}
        />
      </div>
      <div className="sf-icons">
        {ALIGN.map(([mode, label, icon]) => (
          <IconAction
            key={mode}
            icon={icon}
            label={label}
            onPress={() => commit(alignNodes(asset, selected, mode), label)}
          />
        ))}
      </div>
    </PanelSection>
  );
}

function Appearance({ asset, selected, commit }: PanelProps) {
  const dna = useEditor((s) => s.doc.dna);
  const painted = selected.flatMap((id) => paintedOf(asset, id));
  const first = painted[0];
  const node = selected.length === 1 ? asset.nodes[selected[0]!] : undefined;
  if (!first) return null;
  const style = (patch: StylePatch, label: string, coalesce?: string) =>
    commit(setStyle(asset, selected, patch), label, coalesce);
  return (
    <>
      <PanelSection id="ve-fill" title="Fill">
        <PaintButton prop="fill" node={first} dna={dna} onStyle={style} />
        <Amount
          label="Opacity"
          value={Math.round(((node ?? first).opacity ?? 1) * 100)}
          min={0}
          max={100}
          unit="%"
          neutral={100}
          onChange={(v) =>
            style({ opacity: v >= 100 ? undefined : v / 100 }, "Change opacity", "opacity")
          }
        />
        {first.type === "path" && !first.live ? (
          <label className="sf-check">
            <input
              type="checkbox"
              checked={first.fillRule === "evenodd"}
              onChange={(e) =>
                style({ fillRule: e.target.checked ? "evenodd" : "nonzero" }, "Change overlaps")
              }
            />
            Holes where lines cross
          </label>
        ) : null}
      </PanelSection>
      <PanelSection id="ve-line" title="Line">
        <StrokeFields node={first} dna={dna} open={painted.some(isOpen)} onStyle={style} />
      </PanelSection>
      <BrushSection
        id="ve-brush"
        node={first}
        asset={asset}
        assetId={asset.id}
        onStyle={style}
        onExpand={() =>
          commit(
            painted.reduce((next, n) => (n.brush ? expandLine(next, n.id) : next), asset),
            "Expand brush",
          )
        }
      />
    </>
  );
}

function ShapeNumbers({ asset, selected, commit, onEditPoints }: PanelProps) {
  const node = selected.length === 1 ? asset.nodes[selected[0]!] : undefined;
  if (!node || node.type === "group") return null;
  const live = liveOf(node);
  if (!live) return null;
  return (
    <PanelSection id="ve-shape" title={KIND_NAMES[live.kind]}>
      <LiveFields
        live={live}
        onChange={(next, label, key) =>
          commit(
            { ...asset, nodes: { ...asset.nodes, [node.id]: withLive(node, next) } },
            label,
            key,
          )
        }
      />
      <Button
        onPress={() => {
          commit(convertToPath(asset, selected), "Convert to path");
          onEditPoints();
        }}
      >
        Convert to path
      </Button>
    </PanelSection>
  );
}

const POINT_MODES = [
  { id: "corner", label: "Corner", icon: Workflow },
  { id: "free", label: "Free handles", icon: SplinePointer },
  { id: "smooth", label: "Smooth", icon: Spline, hint: "S" },
  { id: "mirrored", label: "Mirrored", icon: Waypoints },
] as const;

function PointSection(props: PanelProps) {
  const { asset, points, subpaths, pathId, commit, onSplit, adjusted, onAdjust } = props;
  const anchors = points.flatMap((p) => subpaths[p.subpath]?.anchors[p.anchor] ?? []);
  const first = anchors[0];
  if (!pathId || !first) return null;
  const apply = (next: SubPath[], label: string, key?: string) =>
    commit(withAnchors(asset, pathId, next), label, key);
  const modes = new Set(anchors.map(pointMode));
  const at = toArtwork(asset, pathId, first);
  const last = points.at(-1)!;
  const handle = last.side && subpaths[last.subpath]?.anchors[last.anchor]?.[last.side];
  return (
    <PanelSection id="ve-point" title={anchors.length > 1 ? `${anchors.length} points` : "Point"}>
      <IconChoice<PointMode>
        label="Point type"
        value={modes.size === 1 ? pointMode(first) : null}
        options={POINT_MODES}
        onChange={(mode) => apply(setPointMode(subpaths, points, mode), "Change point")}
      />
      <Row>
        <Exact
          label="Point X"
          prefix="X"
          value={at.x}
          onCommit={(x) =>
            commit(
              movePointsBy(asset, pathId, subpaths, points, { x: x - at.x, y: 0 }),
              "Move point",
              "point-x",
            )
          }
        />
        <Exact
          label="Point Y"
          prefix="Y"
          value={at.y}
          onCommit={(y) =>
            commit(
              movePointsBy(asset, pathId, subpaths, points, { x: 0, y: y - at.y }),
              "Move point",
              "point-y",
            )
          }
        />
      </Row>
      {handle ? (
        <p className="sf-note">
          Handle {Math.round(Math.hypot(handle.x - first.x, handle.y - first.y) * 10) / 10} long
        </p>
      ) : null}
      <Amount
        label="Corner radius"
        value={adjusted("round")}
        min={0}
        max={Math.round(Math.min(asset.viewBox[2], asset.viewBox[3]) / 2) || 1}
        limits={[0, 10000]}
        neutral={0}
        onChange={(v) => onAdjust("round", v)}
      />
      {anchors.length > 1 ? (
        <div className="sf-icons">
          {ALIGN.map(([mode, label, icon]) => (
            <IconAction
              key={mode}
              icon={icon}
              label={`${label} points`}
              onPress={() => apply(alignPoints(subpaths, points, mode), "Align points")}
            />
          ))}
        </div>
      ) : null}
      <div className="sf-icons">
        <IconAction label="Add point after" icon={Plus} onPress={props.onAddPoint} />
        <IconAction
          label={anchors.length > 1 ? "Delete points" : "Delete point"}
          hint="Del"
          icon={Trash2}
          onPress={() => {
            apply(deletePoints(subpaths, points), "Delete point");
            props.onPoints([]);
          }}
        />
        <IconAction label="Split here" icon={Scissors} onPress={onSplit} />
        {props.onJoinPoints ? <Button onPress={props.onJoinPoints}>Join ends</Button> : null}
      </div>
    </PanelSection>
  );
}

function PathSection(props: PanelProps) {
  const { asset, selected, adjusted, onAdjust, commit } = props;
  const leaves = selected.flatMap((id) => leavesOf(asset, id));
  const group = selected.length === 1 ? asset.nodes[selected[0]!] : undefined;
  if (leaves.length === 0) return null;
  const count = leaves.reduce(
    (sum, leaf) => sum + (asPath(leaf).d.match(/[MLCQA]/gi)?.length ?? 0),
    0,
  );
  const flatten = group?.type === "group" && (group.combine || group.repeat);
  return (
    <PanelSection
      id="ve-path"
      title="Path"
      startOpen={false}
      summary={`${count} ${count === 1 ? "point" : "points"}`}
    >
      <Amount
        label="Offset"
        value={adjusted("offset")}
        min={-Math.round(Math.max(asset.viewBox[2], asset.viewBox[3]) / 4)}
        max={Math.round(Math.max(asset.viewBox[2], asset.viewBox[3]) / 4)}
        limits={[-10000, 10000]}
        neutral={0}
        onChange={(v) => onAdjust("offset", v)}
      />
      <Amount
        label="Simplify"
        value={adjusted("simplify")}
        min={0}
        max={100}
        unit="%"
        neutral={0}
        onChange={(v) => onAdjust("simplify", v)}
      />
      <div className="sf-actions">
        <Button isDisabled={!props.onOutline} onPress={() => props.onOutline?.()}>
          Outline line
        </Button>
        <Button isDisabled={!props.onReverse} onPress={() => props.onReverse?.()}>
          Reverse
        </Button>
        {flatten ? (
          <Button
            onPress={() => {
              if (group.repeat) return commit(expandRepeat(asset, group.id), "Separate copies");
              const { children, combine, type: _, ...rest } = group;
              const nodes = { ...asset.nodes };
              for (const child of children) delete nodes[child];
              nodes[group.id] = { ...rest, type: "path", d: combine?.d ?? "M0 0" } as Leaf;
              commit({ ...asset, nodes }, "Flatten shapes");
            }}
          >
            {group.repeat ? "Separate copies" : "Flatten"}
          </Button>
        ) : null}
      </div>
    </PanelSection>
  );
}

function BlendPanel({ asset, selected, commit, onSelect, scopeId }: PanelProps) {
  return (
    <BlendSection
      asset={asset}
      selected={selected}
      onChange={(made, label, key) => {
        commit(made.asset, label, key);
        onSelect(made.ids, scopeId);
      }}
    />
  );
}

function RepeatSection({ asset, selected, commit, onSelect, scopeId }: PanelProps) {
  if (selected.length === 0) return null;
  const node = selected.length === 1 ? asset.nodes[selected[0]!] : undefined;
  const repeat = node?.type === "group" ? node.repeat : undefined;
  const { repeat: _, ...once } = (node ?? {}) as { repeat?: Repeat };
  const size =
    (repeat ? bounds(once as VectorNode, asset) : selectionBounds(asset, selected)) ??
    ({ width: 10, height: 10 } as const);
  return (
    <PanelSection id="ve-repeat" title="Repeat" startOpen={Boolean(repeat)}>
      <RepeatFields
        repeat={repeat}
        size={size}
        onChange={(next, label, key) => {
          const made = setRepeat(asset, selected, next);
          commit(made.asset, label, key);
          onSelect(made.ids, scopeId);
        }}
      />
    </PanelSection>
  );
}

function Recolour({ asset, commit }: PanelProps) {
  const dna = useEditor((s) => s.doc.dna);
  const [error, setError] = useState<string | null>(null);
  const uses = listPaints(asset);
  if (uses.length === 0) return null;
  const literal = uses.some((u) => typeof u.paint === "string" && u.paint !== "transparent");
  return (
    <PanelSection id="ve-recolour" title="Recolour">
      <ul className="ve-colours">
        {uses.map((use, i) => {
          const name = typeof use.paint === "string" ? use.paint : use.paint.token.slice(6);
          const count = use.fills.length + use.strokes.length + use.stops.length;
          return (
            // By place, so that the picker stays open while its colour changes.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <li key={i}>
              <PopoverButton
                label={`Recolour ${name}`}
                button={
                  <>
                    <span
                      className="ve-swatch"
                      style={{ background: colorOf(dna, use.paint, "transparent") }}
                    />
                    <span className="sf-paint-name">{name}</span>
                  </>
                }
              >
                <ColourPanel
                  none={false}
                  label="Colour"
                  value={use.paint as never}
                  onPick={(paint) =>
                    commit(replacePaint(asset, use.paint, paint as Paint), "Recolour artwork")
                  }
                  onError={setError}
                />
                {error ? (
                  <p className="field-error" role="alert">
                    {error}
                  </p>
                ) : null}
              </PopoverButton>
              <span className="ve-count">{count}</span>
            </li>
          );
        })}
      </ul>
      {literal ? (
        <Button onPress={() => commit(mapPaintsToTokens(asset, dna.color), "Match brand colours")}>
          Match brand
        </Button>
      ) : null}
    </PanelSection>
  );
}

function Layers({ asset, selected, scopeId, onSelect, commit }: PanelProps) {
  // Combined shapes and repeats read as one thing until they are opened.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const rows = (parent: string | null, depth: number): React.ReactNode =>
    [...childrenOf(asset, parent)].reverse().map((id) => {
      const node = asset.nodes[id];
      if (!node) return null;
      const label = nodeLabel(node);
      const chosen = selected.includes(id);
      const folds = node.type === "group" && Boolean(node.combine || node.repeat || node.blend);
      const inside = scopeId === id || (scopeId !== null && leavesInclude(asset, id, scopeId));
      const shown = node.type === "group" && (!folds || open.has(id) || inside);
      return (
        <li key={id}>
          <div className="ve-layer" data-chosen={chosen || undefined}>
            <span style={{ width: depth * 12 }} />
            {folds ? (
              <button
                type="button"
                className="ve-fold"
                aria-label={`Shapes in ${label}`}
                aria-expanded={shown}
                onClick={() => {
                  const next = new Set(open);
                  if (shown) next.delete(id);
                  else next.add(id);
                  setOpen(next);
                  if (shown && inside) onSelect([id], parent);
                }}
              >
                {shown ? (
                  <ChevronDown size={12} aria-hidden />
                ) : (
                  <ChevronRight size={12} aria-hidden />
                )}
              </button>
            ) : null}
            <button
              type="button"
              className="ve-layer-name"
              aria-pressed={chosen}
              disabled={!nodeBounds(asset, id)}
              onClick={(e) =>
                onSelect(
                  (e.shiftKey || e.ctrlKey || e.metaKey) && scopeId === parent
                    ? chosen
                      ? selected.filter((s) => s !== id)
                      : [...selected, id]
                    : [id],
                  parent,
                )
              }
            >
              {label}
            </button>
            <IconAction
              icon={node.hidden ? EyeOff : Eye}
              label={`${node.hidden ? "Show" : "Hide"} ${label}`}
              onPress={() =>
                commit(
                  setStyle(asset, [id], { hidden: node.hidden ? undefined : true }),
                  node.hidden ? "Show shape" : "Hide shape",
                )
              }
            />
          </div>
          {shown ? <ul>{rows(id, depth + 1)}</ul> : null}
        </li>
      );
    });
  return (
    <PanelSection id="ve-layers" title="Shape layers">
      {asset.rootIds.length === 0 ? (
        <p className="sf-note">Empty</p>
      ) : (
        <ul className="ve-layers">{rows(null, 0)}</ul>
      )}
    </PanelSection>
  );
}

const leavesInclude = (asset: VectorAsset, id: string, target: string): boolean => {
  const node = asset.nodes[id];
  return (
    node?.type === "group" &&
    node.children.some((c) => c === target || leavesInclude(asset, c, target))
  );
};

export function SidePanel(props: PanelProps) {
  const dna = useEditor((s) => s.doc.dna);
  return (
    <StyleContext.Provider value={styleContext(dna)}>
      <div className="ve-panel">
        {props.lead}
        <PointSection {...props} />
        <ShapeNumbers {...props} />
        <Arrange {...props} />
        <Appearance {...props} />
        <BlendPanel {...props} />
        <RepeatSection {...props} />
        <PathSection {...props} />
        <Recolour {...props} />
        <Layers {...props} />
      </div>
    </StyleContext.Provider>
  );
}
