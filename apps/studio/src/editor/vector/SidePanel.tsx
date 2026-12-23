/** Properties, arrangement, brand colours and layers of the artwork being edited. */
import type { VectorAsset, VectorNode, VisualDNA } from "@rune/document";
import {
  deletePoint,
  listPaints,
  mapPaintsToTokens,
  replacePaint,
  type SubPath,
  toggleSmooth,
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
  Copy,
  Eye,
  EyeOff,
  Group,
  Shapes,
  Trash2,
  Ungroup,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { ColorPicker } from "../inspector/fields.tsx";
import { StyleContext, type StyleCtx } from "../inspector/style-context.tsx";
import "../inspector/inspector.css";
import { multiply, rotation, scaling, translation } from "@rune/graphics";
import { useEditor } from "../store-context.tsx";
import { colorOf } from "./Artwork.tsx";
import { fitInto } from "./library.ts";
import {
  addPointAfter,
  alignNodes,
  childrenOf,
  convertToPath,
  distributeNodes,
  leavesOf,
  nodeBounds,
  type Paint,
  reorder,
  type StylePatch,
  selectionBounds,
  setStyle,
  transformNodes,
  withAnchors,
} from "./model.ts";

const LibraryDialog = lazy(() => import("./LibraryDialog.tsx"));

interface Actions {
  remove(): void;
  duplicate(): void;
  group(): void;
  ungroup(): void;
  editPoints(): void;
}

interface Props {
  asset: VectorAsset;
  selected: string[];
  scopeId: string | null;
  point: { subpath: number; anchor: number } | null;
  subpaths: SubPath[];
  pathId: string | null;
  onSelect(ids: string[], scope: string | null): void;
  commit(next: VectorAsset, label?: string, coalesce?: string): void;
  actions: Actions;
}

const ALIGN = [
  ["left", "Align left", AlignStartVertical],
  ["center", "Align centre", AlignCenterVertical],
  ["right", "Align right", AlignEndVertical],
  ["top", "Align top", AlignStartHorizontal],
  ["middle", "Align middle", AlignCenterHorizontal],
  ["bottom", "Align bottom", AlignEndHorizontal],
] as const;

export const nodeLabel = (node: VectorNode) =>
  node.name ||
  { path: "Path", rect: "Rectangle", ellipse: "Ellipse", line: "Line", group: "Group" }[node.type];

/** Lets the inspector's colour field be used outside a node's style. */
const styleContext = (dna: VisualDNA) => ({ dna }) as StyleCtx;

function NumberField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const done = () => {
    const n = Number(text);
    setText(null);
    if (text !== null && text.trim() !== "" && Number.isFinite(n) && n !== value) onCommit(n);
  };
  return (
    <label className="ve-field">
      <span>{label}</span>
      <input
        className="input"
        inputMode="decimal"
        value={text ?? String(Math.round(value * 100) / 100)}
        onChange={(e) => setText(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => e.key === "Enter" && done()}
      />
    </label>
  );
}

function Properties({ asset, selected, commit, actions }: Props) {
  const [error, setError] = useState<string | null>(null);
  const leaves = selected.flatMap((id) => leavesOf(asset, id));
  const first = leaves[0];
  const node = selected.length === 1 ? asset.nodes[selected[0]!] : undefined;
  const box = selectionBounds(asset, selected);
  if (!first || !box) return null;
  const style = (patch: StylePatch, label: string, coalesce?: string) =>
    commit(setStyle(asset, selected, patch), label, coalesce);
  const resize = (width: number, height: number) => {
    const sx = width / (box.width || 1);
    const sy = height / (box.height || 1);
    commit(
      transformNodes(
        asset,
        selected,
        multiply(translation(box.x, box.y), multiply(scaling(sx, sy), translation(-box.x, -box.y))),
      ),
      "Resize shape",
    );
  };
  const move = (dx: number, dy: number) =>
    commit(transformNodes(asset, selected, translation(dx, dy)), "Move shape");
  const turn = (degrees: number) => {
    const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    commit(
      transformNodes(
        asset,
        selected,
        multiply(translation(c.x, c.y), multiply(rotation(degrees), translation(-c.x, -c.y))),
      ),
      "Rotate shape",
    );
  };
  const paint = (prop: "fill" | "stroke", title: string) => (
    <div className="ve-paint">
      <div className="ve-paint-head">
        <span>{title}</span>
        <Button
          variant="ghost"
          aria-label={`No ${title.toLowerCase()}`}
          onPress={() => style({ [prop]: "none" }, `Remove ${title.toLowerCase()}`)}
        >
          None
        </Button>
      </div>
      <ColorPicker
        label={title}
        value={first[prop] === "none" ? undefined : first[prop]}
        onPick={(value) =>
          style(
            {
              [prop]: value as Paint,
              ...(prop === "stroke" && first.strokeWidth === undefined && { strokeWidth: 1 }),
            },
            `Change ${title.toLowerCase()}`,
          )
        }
        onError={setError}
      />
    </div>
  );
  const select = <K extends "strokeLinecap" | "strokeLinejoin" | "fillRule">(
    key: K,
    label: string,
    options: [string, string][],
  ) => (
    <label className="ve-field">
      <span>{label}</span>
      <select
        className="input"
        value={first[key] ?? ""}
        onChange={(e) =>
          style({ [key]: (e.target.value || undefined) as VectorNode[K] }, `Change ${label}`)
        }
      >
        <option value="">Default</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <section className="ve-section" aria-label="Position and size">
        <div className="ve-grid">
          <NumberField label="X" value={box.x} onCommit={(v) => move(v - box.x, 0)} />
          <NumberField label="Y" value={box.y} onCommit={(v) => move(0, v - box.y)} />
          <NumberField
            label="W"
            value={box.width}
            onCommit={(v) => v > 0 && resize(v, box.height)}
          />
          <NumberField
            label="H"
            value={box.height}
            onCommit={(v) => v > 0 && resize(box.width, v)}
          />
          <NumberField label="Rotate by" value={0} onCommit={turn} />
        </div>
        <div className="ve-row">
          <IconButton icon={Copy} label="Duplicate shape" onPress={actions.duplicate} />
          <IconButton icon={Trash2} label="Delete shape" onPress={actions.remove} />
          <IconButton
            icon={Group}
            label="Group"
            isDisabled={selected.length < 2}
            onPress={actions.group}
          />
          <IconButton
            icon={Ungroup}
            label="Ungroup"
            isDisabled={node?.type !== "group"}
            onPress={actions.ungroup}
          />
          <IconButton
            icon={ArrowUp}
            label="Bring forward"
            onPress={() => commit(reorder(asset, selected, "forward"), "Change order")}
          />
          <IconButton
            icon={ArrowDown}
            label="Send backward"
            onPress={() => commit(reorder(asset, selected, "backward"), "Change order")}
          />
        </div>
        <div className="ve-row">
          {ALIGN.map(([mode, label, icon]) => (
            <IconButton
              key={mode}
              icon={icon}
              label={label}
              onPress={() => commit(alignNodes(asset, selected, mode), label)}
            />
          ))}
          <IconButton
            icon={AlignHorizontalDistributeCenter}
            label="Space evenly across"
            isDisabled={selected.length < 3}
            onPress={() => commit(distributeNodes(asset, selected, "horizontal"), "Distribute")}
          />
          <IconButton
            icon={AlignVerticalDistributeCenter}
            label="Space evenly down"
            isDisabled={selected.length < 3}
            onPress={() => commit(distributeNodes(asset, selected, "vertical"), "Distribute")}
          />
        </div>
        {node && node.type !== "path" && node.type !== "group" ? (
          <Button
            onPress={() => {
              commit(convertToPath(asset, selected), "Convert to path");
              actions.editPoints();
            }}
          >
            Convert to path
          </Button>
        ) : null}
      </section>
      <section className="ve-section" aria-label="Appearance">
        {paint("fill", "Fill")}
        {paint("stroke", "Outline")}
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="ve-grid">
          <NumberField
            label="Outline width"
            value={first.strokeWidth ?? 1}
            onCommit={(v) =>
              style({ strokeWidth: Math.min(1000, Math.max(0, v)) }, "Outline width")
            }
          />
          <NumberField
            label="Opacity %"
            value={(node ?? first).opacity === undefined ? 100 : (node ?? first).opacity! * 100}
            onCommit={(v) =>
              style({ opacity: Math.min(100, Math.max(0, v)) / 100 }, "Change opacity")
            }
          />
          {select("strokeLinecap", "Line ends", [
            ["butt", "Flat"],
            ["round", "Round"],
            ["square", "Square"],
          ])}
          {select("strokeLinejoin", "Corners", [
            ["miter", "Sharp"],
            ["round", "Round"],
            ["bevel", "Cut"],
          ])}
          {select("fillRule", "Overlaps", [
            ["nonzero", "Filled"],
            ["evenodd", "Holes"],
          ])}
        </div>
      </section>
    </>
  );
}

function PointSection({ asset, point, subpaths, pathId, commit }: Props) {
  if (!pathId) return null;
  const anchor = point ? subpaths[point.subpath]?.anchors[point.anchor] : undefined;
  const apply = (next: SubPath[], label: string) => commit(withAnchors(asset, pathId, next), label);
  return (
    <section className="ve-section" aria-label="Point">
      <h3>Point</h3>
      {point && anchor ? (
        <div className="ve-row ve-wrap">
          <Button
            onPress={() => apply(toggleSmooth(subpaths, point), "Change point")}
            aria-pressed={anchor.smooth}
          >
            {anchor.smooth ? "Make corner" : "Make smooth"}
          </Button>
          <Button
            onPress={() => apply(addPointAfter(subpaths, point.subpath, point.anchor), "Add point")}
          >
            Add point after
          </Button>
          <Button onPress={() => apply(deletePoint(subpaths, point), "Delete point")}>
            Delete point
          </Button>
        </div>
      ) : (
        <p className="hint">Pick a point on the path.</p>
      )}
    </section>
  );
}

function BrandColours({ asset, commit }: Props) {
  const dna = useEditor((s) => s.doc.dna);
  const uses = listPaints(asset);
  const tokens = Object.keys(dna.color);
  if (uses.length === 0) return null;
  const literal = uses.some((u) => typeof u.paint === "string" && u.paint !== "transparent");
  return (
    <section className="ve-section" aria-label="Recolour">
      <h3>Colours in this artwork</h3>
      <ul className="ve-colours">
        {uses.map((use) => {
          const current = typeof use.paint === "string" ? use.paint : use.paint.token;
          const count = use.fills.length + use.strokes.length;
          return (
            <li key={current}>
              <span
                className="ve-swatch"
                style={{ background: colorOf(dna, use.paint, "transparent") }}
                aria-hidden
              />
              <span className="ve-count">
                {count} {count === 1 ? "use" : "uses"}
              </span>
              <select
                className="input"
                aria-label={`Recolour ${current}`}
                value={typeof use.paint === "string" ? "" : use.paint.token}
                onChange={(e) =>
                  e.target.value &&
                  commit(
                    replacePaint(asset, use.paint, { token: e.target.value }),
                    "Recolour artwork",
                  )
                }
              >
                <option value="">{current}</option>
                {tokens.map((key) => (
                  <option key={key} value={`color.${key}`}>
                    Brand: {key}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
      {literal ? (
        <Button onPress={() => commit(mapPaintsToTokens(asset, dna.color), "Match brand colours")}>
          Match all to brand colours
        </Button>
      ) : null}
    </section>
  );
}

function Layers({ asset, selected, scopeId, onSelect, commit }: Props) {
  const rows = (parent: string | null, depth: number): React.ReactNode =>
    [...childrenOf(asset, parent)].reverse().map((id) => {
      const node = asset.nodes[id];
      if (!node) return null;
      const label = nodeLabel(node);
      const chosen = selected.includes(id);
      return (
        <li key={id}>
          <div className="ve-layer" data-chosen={chosen || undefined}>
            <button
              type="button"
              className="ve-layer-name"
              style={{ paddingLeft: 6 + depth * 12 }}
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
            <IconButton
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
          {node.type === "group" ? <ul>{rows(id, depth + 1)}</ul> : null}
        </li>
      );
    });
  return (
    <section className="ve-section" aria-label="Shape layers">
      <h3>Layers</h3>
      {asset.rootIds.length === 0 ? (
        <p className="hint">Nothing drawn yet. Pick the pen or a shape tool.</p>
      ) : (
        <ul className="ve-layers">{rows(null, 0)}</ul>
      )}
    </section>
  );
}

export function SidePanel(props: Props) {
  const dna = useEditor((s) => s.doc.dna);
  const [library, setLibrary] = useState(false);
  return (
    <StyleContext.Provider value={styleContext(dna)}>
      <div className="ve-panel">
        <Button onPress={() => setLibrary(true)}>
          <Shapes size={14} aria-hidden /> Add shape or icon
        </Button>
        {library ? (
          <Suspense fallback={null}>
            <LibraryDialog
              onClose={() => setLibrary(false)}
              onPick={(picked) => {
                const added = fitInto(props.asset, picked, props.scopeId);
                props.commit(added.asset, "Add shape");
                props.onSelect([added.id], props.scopeId);
                setLibrary(false);
              }}
            />
          </Suspense>
        ) : null}
        <PointSection {...props} />
        <Properties {...props} />
        <BrandColours {...props} />
        <Layers {...props} />
      </div>
    </StyleContext.Provider>
  );
}
