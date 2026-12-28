/** Unit, scale and lettering of the whole drawing, and its layers. */
import {
  createId,
  DRAFT_LINES,
  type Drafting,
  type DraftLayer,
  type DraftSheet,
} from "@rune/document";
import { formatLength, isImperial, SNAPS, type SnapKind } from "@rune/drafting";
import { Eye, EyeOff, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Segmented } from "../../ui/primitives.tsx";
import { ColourField } from "../colour/ColourField.tsx";
import { IconAction, PanelSection, Row } from "../controls/index.tsx";
import { DraftInput } from "../inspector/DraftInput.tsx";
import type { DraftSession } from "./session.ts";
import { PaperField, ScaleField } from "./values.tsx";

const NOTHING = { set: [], remove: [] };
const ENDS = [
  { id: "arrow", label: "Arrows" },
  { id: "tick", label: "Ticks" },
  { id: "dot", label: "Dots" },
] as const;
const UNITS = [
  { id: "mm", label: "mm" },
  { id: "cm", label: "cm" },
  { id: "m", label: "m" },
  { id: "in", label: "in" },
  { id: "ft", label: "ft" },
] as const;

export function SheetSection({ d, session }: { d: Drafting; session: DraftSession }) {
  const change = (label: string, sheet: Partial<DraftSheet>, key?: string) =>
    session.commit(label, NOTHING, { sheet, ...(key && { key }) });
  const places = isImperial(d.unit) ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4];
  return (
    <PanelSection id="drawing-sheet" title="Drawing">
      <Row label="Unit">
        <Segmented
          label="Unit"
          value={d.unit}
          options={[...UNITS]}
          onChange={(unit) =>
            change("Change unit", {
              unit,
              // The same fineness in the other family: a tenth of a millimetre, a sixteenth.
              precision: { mm: 1, cm: 2, m: 3, in: 4, ft: 4 }[unit],
            })
          }
        />
      </Row>
      <div className="dr-pair">
        <Row label="Scale">
          <ScaleField
            unit={d.unit}
            value={d.scale}
            onChange={(scale) => change("Change scale", { scale }, "scale")}
          />
        </Row>
        <Row label="Precision">
          <select
            className="input"
            aria-label="Precision"
            value={d.precision}
            onChange={(e) => change("Change precision", { precision: Number(e.target.value) })}
          >
            {places.map((n) => (
              <option key={n} value={n}>
                {isImperial(d.unit) ? (n === 0 ? '1"' : `1/${2 ** n}"`) : (10 ** -n).toFixed(n)}
              </option>
            ))}
          </select>
        </Row>
      </div>
      <Row label="Dimensions">
        <PaperField
          label="Letter height of dimensions on paper"
          prefix="Height"
          least={0.5}
          most={50}
          value={d.textHeight}
          onChange={(textHeight) => change("Change letter height", { textHeight }, "letters")}
        />
        <select
          className="input"
          aria-label="Ends of dimension lines"
          value={d.ends ?? "arrow"}
          onChange={(e) => change("Change line ends", { ends: e.target.value as "arrow" })}
        >
          {ENDS.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
      </Row>
    </PanelSection>
  );
}

const SNAP_LABELS: Partial<Record<SnapKind, string>> = {
  end: "Ends",
  crossing: "Crossings",
  centre: "Centres",
  mid: "Middles",
  quarter: "Quarters",
  tangent: "Tangents",
  perpendicular: "Square to",
  on: "On lines",
};
export function SnapSection({
  snaps,
  grid,
  onSnaps,
  onGrid,
}: {
  snaps: ReadonlySet<SnapKind>;
  grid: boolean;
  onSnaps: (snaps: ReadonlySet<SnapKind>) => void;
  onGrid: (on: boolean) => void;
}) {
  return (
    <PanelSection id="drawing-snaps" title="Snap to" startOpen={false}>
      <div className="dr-checks">
        {SNAPS.filter((k) => SNAP_LABELS[k]).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={snaps.has(k)}
              onChange={(e) => {
                const next = new Set(snaps);
                if (e.target.checked) next.add(k);
                else next.delete(k);
                onSnaps(next);
              }}
            />
            {SNAP_LABELS[k]}
          </label>
        ))}
        <label>
          <input type="checkbox" checked={grid} onChange={(e) => onGrid(e.target.checked)} />
          Grid
        </label>
      </div>
    </PanelSection>
  );
}

const LINE_NAMES: Record<(typeof DRAFT_LINES)[number], string> = {
  solid: "Solid",
  dashed: "Dashed",
  centre: "Centre line",
  dotted: "Dotted",
  phantom: "Dash, two dots",
};

export function LayersSection({
  d,
  session,
  active,
  onActive,
}: {
  d: Drafting;
  session: DraftSession;
  active: string;
  onActive: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const layer = d.layers.find((l) => l.id === active) ?? (d.layers[0] as DraftLayer);
  const put = (label: string, layers: DraftLayer[], key?: string) =>
    session.commit(label, NOTHING, { sheet: { layers }, ...(key && { key }) });
  const change = (id: string, label: string, patch: Partial<DraftLayer>, key?: string) =>
    put(
      label,
      d.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      key && `${key}:${id}`,
    );
  const add = () => {
    const names = new Set(d.layers.map((l) => l.name));
    let n = d.layers.length + 1;
    while (names.has(`Layer ${n}`)) n++;
    const made: DraftLayer = {
      ...layer,
      id: createId("l"),
      name: `Layer ${n}`,
      hidden: false,
      locked: false,
    };
    if (put("Add layer", [...d.layers, made])) onActive(made.id);
  };
  const remove = () => {
    const rest = d.layers.filter((l) => l.id !== layer.id);
    const next = rest[0];
    if (!next) return;
    const set = Object.values(d.entities)
      .filter((e) => e.layer === layer.id)
      .map((e) => ({ ...e, layer: next.id }));
    if (session.commit("Delete layer", { set, remove: [] }, { sheet: { layers: rest } })) {
      onActive(next.id);
    }
  };
  return (
    <PanelSection
      id="drawing-layers"
      title="Layers"
      actions={<IconAction label="Add layer" icon={Plus} onPress={add} />}
    >
      <ul className="dr-layers" aria-label="Layers">
        {d.layers.map((l) => (
          <li key={l.id} data-on={l.id === layer.id || undefined}>
            <button
              type="button"
              className="dr-layer"
              aria-pressed={l.id === layer.id}
              onClick={() => {
                // What is drawn next has to be seen.
                if (l.hidden || l.locked)
                  change(l.id, "Show layer", { hidden: false, locked: false });
                onActive(l.id);
              }}
            >
              <svg viewBox="0 0 26 10" width="26" height="10" aria-hidden>
                <rect width="26" height="10" rx="2" className="dr-swatch" />
                <line
                  x1="3"
                  x2="23"
                  y1="5"
                  y2="5"
                  stroke={l.color}
                  strokeWidth={Math.max(1, Math.min(6, l.width * 4))}
                  strokeDasharray={
                    {
                      solid: undefined,
                      dashed: "5 2.5",
                      centre: "9 2 3 2",
                      dotted: "1.5 2",
                      phantom: "7 2 2 2 2 2",
                    }[l.line]
                  }
                />
              </svg>
              <span>{l.name}</span>
            </button>
            <IconAction
              label={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`}
              icon={l.hidden ? EyeOff : Eye}
              onPress={() => {
                change(l.id, l.hidden ? "Show layer" : "Hide layer", { hidden: !l.hidden });
                const other = d.layers.find((o) => o.id !== l.id && !o.hidden && !o.locked);
                if (!l.hidden && l.id === layer.id && other) onActive(other.id);
              }}
            />
            <IconAction
              label={l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`}
              icon={l.locked ? Lock : LockOpen}
              onPress={() =>
                change(l.id, l.locked ? "Unlock layer" : "Lock layer", { locked: !l.locked })
              }
            />
          </li>
        ))}
      </ul>
      <Row label="Name">
        <DraftInput<string>
          label="Layer name"
          value={layer.name}
          toText={(v) => v}
          parse={(text) =>
            text.trim() && text.length <= 120
              ? { ok: true, value: text }
              : { ok: false, error: "Type a name of up to 120 letters" }
          }
          onCommit={(name) => name && change(layer.id, "Rename layer", { name }, "name")}
          onError={setError}
        />
        {d.layers.length > 1 ? (
          <IconAction label="Delete layer" icon={Trash2} onPress={remove} />
        ) : null}
      </Row>
      <Row label="Line">
        <PaperField
          label="Line width on paper"
          prefix="Width"
          least={0.05}
          most={5}
          by={0.05}
          value={layer.width}
          onChange={(width) => change(layer.id, "Change line width", { width }, "width")}
        />
        <select
          className="input"
          aria-label="Line type"
          value={layer.line}
          onChange={(e) =>
            change(layer.id, "Change line type", { line: e.target.value as DraftLayer["line"] })
          }
        >
          {DRAFT_LINES.map((id) => (
            <option key={id} value={id}>
              {LINE_NAMES[id]}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Colour">
        <ColourField
          label="Layer colour"
          value={layer.color}
          onPick={(v) => {
            // Colours of a drawing go to other programs, so they are plain colours without tokens.
            if (typeof v === "string" && /^#[0-9a-f]{6}/i.test(v)) {
              change(layer.id, "Change layer colour", { color: v.slice(0, 7) }, "colour");
            }
          }}
          onError={setError}
        />
      </Row>
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
    </PanelSection>
  );
}

export const sizeText = (d: Drafting, w: number, h: number): string =>
  `${formatLength(w, d, true)} × ${formatLength(h, d, true)}`;
