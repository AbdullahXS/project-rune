/** What is selected: exact numbers of one shape, or what several have in common. */
import type { DraftEntity, Drafting } from "@rune/document";
import {
  areaOf,
  boxOf,
  type Change,
  cutCorners,
  deg,
  dist,
  type Edit,
  formatArea,
  formatLength,
  isClosed,
  isShape,
  joinBoxes,
  lengthOf,
  type Move,
  movedEntity,
  type Of,
  type P,
  piecesOf,
  polar,
  type Shape,
  turn,
} from "@rune/drafting";
import { type ReactNode, useState } from "react";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { PanelSection, Row } from "../controls/index.tsx";
import { DraftInput } from "../inspector/DraftInput.tsx";
import { HatchSelect } from "./Entry.tsx";
import type { DraftSession } from "./session.ts";
import { AngleField, LengthField, PaperField } from "./values.tsx";

const NAMES: Record<DraftEntity["type"], string> = {
  line: "Line",
  circle: "Circle",
  arc: "Arc",
  polyline: "Outline",
  text: "Text",
  dimension: "Dimension",
  angle: "Angle",
  radius: "Radius",
  reading: "Reading",
  leader: "Leader",
  hatch: "Hatch",
};
const TINY = 1e-6;
const pt = (p: P): [number, number] => [p[0], p[1]];
const lineAngle = (e: Of<"line">) => deg(turn(Math.atan2(e.b[1] - e.a[1], e.b[0] - e.a[0])));

/** The common value of all, or null. */
function same<T, V>(list: readonly T[], of: (item: T) => V): V | null {
  const first = of(list[0] as T);
  return list.every((x) => of(x) === first) ? first : null;
}

function Readout({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dr-readout">
      <span>{label}</span>
      <output>{children}</output>
    </div>
  );
}

export function Selection({
  d,
  session,
  ids,
  onEdit,
}: {
  d: Drafting;
  session: DraftSession;
  ids: string[];
  /** Runs a change that may be refused. */
  onEdit: (label: string, edit: Edit) => void;
}) {
  const list = ids.flatMap((id) => d.entities[id] ?? []);
  const [error, setError] = useState<string | null>(null);
  const [corner, setCorner] = useState<number | null>(null);
  const first = list[0];
  if (!first) return null;
  const one = list.length === 1 ? first : null;
  const { unit } = d;
  const key = `edit:${ids.length > 3 ? ids.length : ids.join()}`;
  const put = (label: string, set: DraftEntity[], field: string) => {
    const change: Change = { set, remove: [] };
    const resize = field === "length" || field === "r";
    session.commit(label, change, { key: `${key}:${field}`, ...(resize && { resize }) });
  };
  const each = <T extends DraftEntity["type"]>(
    type: T,
    label: string,
    field: string,
    fn: (e: Of<T>) => DraftEntity,
  ) => put(label, list.filter((e): e is Of<T> => e.type === type).map(fn), field);
  const all = <T extends DraftEntity["type"]>(type: T): Of<T>[] | null =>
    list.every((e) => e.type === type) ? (list as Of<T>[]) : null;

  const shapes = list.filter(isShape);
  const box = joinBoxes(shapes.flatMap((e) => boxOf(e) ?? []));
  const move = (label: string, m: Move, field: string) =>
    put(
      label,
      list.map((e) => movedEntity(e, m)),
      field,
    );
  const length = shapes.reduce((sum, e) => sum + lengthOf(e), 0);
  const closed = shapes.filter(isClosed);
  const area = closed.reduce((sum, e) => sum + (areaOf(e) ?? 0), 0);

  const lines = all("line");
  const circles = all("circle");
  const arcs = all("arc");
  const texts = all("text");
  const hatches = all("hatch");
  const readings = all("reading");
  const words = (
    label: string,
    value: string,
    most: number,
    onChange: (text: string) => void,
    hint?: string,
  ) => (
    <DraftInput<string>
      label={label}
      value={value}
      {...(hint && { placeholder: hint })}
      toText={(v) => v.replaceAll("\n", "\\n")}
      parse={(text) =>
        text.length <= most
          ? { ok: true, value: text.replaceAll("\\n", "\n") }
          : { ok: false, error: "This is too long" }
      }
      onCommit={(v) => onChange(v ?? "")}
      onError={setError}
    />
  );
  const measured =
    one && (one.type === "dimension" || one.type === "angle" || one.type === "radius") ? one : null;
  const poly = one?.type === "polyline" ? one : null;

  return (
    <PanelSection id="drawing-selection" title={one ? NAMES[one.type] : `${list.length} selected`}>
      {lines ? (
        <Row label="Size">
          <LengthField
            label="Length"
            prefix="L"
            unit={unit}
            least={TINY}
            value={same(lines, lengthOf)}
            onChange={(v) =>
              each("line", "Change length", "length", (e) => {
                const u = polar(lineAngle(e));
                return { ...e, b: [e.a[0] + u[0] * v, e.a[1] + u[1] * v] };
              })
            }
          />
          <AngleField
            label="Angle"
            prefix="A"
            value={same(lines, (e) => Math.round(lineAngle(e) * 1e6) / 1e6)}
            onChange={(v) =>
              each("line", "Change angle", "angle", (e) => {
                const [u, l] = [polar(v), dist(e.a, e.b)];
                return { ...e, b: [e.a[0] + u[0] * l, e.a[1] + u[1] * l] };
              })
            }
          />
        </Row>
      ) : null}
      {one?.type === "line"
        ? (["a", "b"] as const).map((end) => (
            <Row key={end} label={end === "a" ? "Start" : "End"}>
              {(["X", "Y"] as const).map((axis, i) => (
                <LengthField
                  key={axis}
                  label={`${end === "a" ? "Start" : "End"} ${axis}`}
                  prefix={axis}
                  unit={unit}
                  value={one[end][i] as number}
                  onChange={(v) => {
                    const p = pt(one[end]);
                    p[i] = v;
                    put("Move point", [{ ...one, [end]: p }], end + axis);
                  }}
                />
              ))}
            </Row>
          ))
        : null}
      {circles || arcs ? (
        <Row label="Size">
          <LengthField
            label="Radius"
            prefix="R"
            unit={unit}
            least={TINY}
            value={same((circles ?? arcs) as Of<"circle">[], (e) => e.r)}
            onChange={(r) =>
              put(
                "Change radius",
                ((circles ?? arcs) as Of<"circle">[]).map((e) => ({ ...e, r })),
                "r",
              )
            }
          />
          {circles ? (
            <LengthField
              label="Diameter"
              prefix="⌀"
              unit={unit}
              least={TINY}
              value={same(circles, (e) => e.r * 2)}
              onChange={(v) => each("circle", "Change diameter", "r", (e) => ({ ...e, r: v / 2 }))}
            />
          ) : null}
        </Row>
      ) : null}
      {one?.type === "circle" || one?.type === "arc" ? (
        <Row label="Centre">
          {(["X", "Y"] as const).map((axis, i) => (
            <LengthField
              key={axis}
              label={`Centre ${axis}`}
              prefix={axis}
              unit={unit}
              value={one.c[i] as number}
              onChange={(v) => {
                const c = pt(one.c);
                c[i] = v;
                put("Move centre", [{ ...one, c }], `c${axis}`);
              }}
            />
          ))}
        </Row>
      ) : null}
      {arcs ? (
        <Row label="Angles">
          <AngleField
            label="Start angle"
            prefix="From"
            value={same(arcs, (e) => e.from)}
            onChange={(from) => each("arc", "Change arc", "from", (e) => ({ ...e, from }))}
          />
          <AngleField
            label="End angle"
            prefix="To"
            value={same(arcs, (e) => e.to)}
            onChange={(to) => each("arc", "Change arc", "to", (e) => ({ ...e, to }))}
          />
        </Row>
      ) : null}
      {box && !lines && !circles && !arcs ? (
        <>
          <Row label="Position">
            {(["X", "Y"] as const).map((axis, i) => {
              const at = i === 0 ? box.x0 : box.y0;
              return (
                <LengthField
                  key={axis}
                  label={axis}
                  prefix={axis}
                  unit={unit}
                  value={at}
                  onChange={(v) =>
                    move("Move", { by: i === 0 ? [v - at, 0] : [0, v - at] }, `p${axis}`)
                  }
                />
              );
            })}
          </Row>
          {poly ? (
            <Row label="Size">
              {(["W", "H"] as const).map((side, i) => {
                const [from, now] = i === 0 ? [box.x0, box.x1 - box.x0] : [box.y0, box.y1 - box.y0];
                // Round sides would no longer be round when stretched one way.
                const round = poly.points.some((p) => p[2]);
                return now > TINY && !round ? (
                  <LengthField
                    key={side}
                    label={i === 0 ? "Width" : "Height"}
                    prefix={side}
                    unit={unit}
                    least={TINY}
                    value={now}
                    onChange={(v) =>
                      put(
                        "Change size",
                        [
                          {
                            ...poly,
                            points: poly.points.map((p) => {
                              const q = pt(p as P);
                              q[i] = from + ((q[i] as number) - from) * (v / now);
                              return q;
                            }),
                          },
                        ],
                        side,
                      )
                    }
                  />
                ) : (
                  <Readout key={side} label={i === 0 ? "Width" : "Height"}>
                    {formatLength(now, d, true)}
                  </Readout>
                );
              })}
            </Row>
          ) : null}
        </>
      ) : null}
      {shapes.some((e) => e.type === "polyline" && e.points.length > 2) ? (
        <Row label="All corners">
          <LengthField
            label="Corner size"
            prefix="R"
            unit={unit}
            least={TINY}
            value={corner ?? 5 * d.scale}
            onChange={setCorner}
          />
          {(["fillet", "chamfer"] as const).map((kind) => (
            <Button
              key={kind}
              onPress={() => {
                const r = corner ?? 5 * d.scale;
                const how =
                  kind === "fillet" ? ({ kind, r } as const) : ({ kind, a: r, b: r } as const);
                const set: Shape[] = [];
                let why = "";
                for (const e of shapes) {
                  if (e.type !== "polyline") continue;
                  const cut = cutCorners(e, null, how);
                  if ("why" in cut) why = cut.why;
                  else set.push(...(cut.set as Shape[]));
                }
                onEdit(
                  kind === "fillet" ? "Round corners" : "Bevel corners",
                  set.length ? { set, remove: [] } : { why },
                );
              }}
            >
              {kind === "fillet" ? "Round" : "Bevel"}
            </Button>
          ))}
        </Row>
      ) : null}
      {texts ? (
        <>
          {one?.type === "text" ? (
            <Row label="Words">
              {words(
                "Words",
                one.text,
                2000,
                (text) => text && put("Change text", [{ ...one, text }], "text"),
              )}
            </Row>
          ) : null}
          <Row label="Letters">
            <PaperField
              label="Letter height on paper"
              prefix="Height"
              least={0.5}
              most={200}
              value={same(texts, (e) => e.height)}
              onChange={(height) =>
                each("text", "Change letter height", "height", (e) => ({ ...e, height }))
              }
            />
            <AngleField
              label="Text angle"
              prefix="Turn"
              value={same(texts, (e) => e.angle)}
              onChange={(angle) => each("text", "Turn text", "turn", (e) => ({ ...e, angle }))}
            />
          </Row>
          <Segmented
            label="Alignment"
            value={same(texts, (e) => e.align) ?? "left"}
            options={[
              { id: "left", label: "Left" },
              { id: "centre", label: "Centre" },
              { id: "right", label: "Right" },
            ]}
            onChange={(align) => each("text", "Align text", "align", (e) => ({ ...e, align }))}
          />
        </>
      ) : null}
      {one?.type === "leader" ? (
        <Row label="Words">
          {words("Words", one.text, 500, (text) => put("Change text", [{ ...one, text }], "text"))}
        </Row>
      ) : null}
      {measured ? (
        <>
          <Row label="Words">
            {words(
              "Words in place of the value",
              measured.text ?? "",
              80,
              (text) => {
                const { text: _, ...rest } = measured;
                put("Change text", [text ? { ...measured, text } : (rest as DraftEntity)], "text");
              },
              session.book.pages.get(measured.id)?.picture.label ?? "<>",
            )}
          </Row>
          {measured.type === "radius" ? (
            <Segmented
              label="Measure"
              value={measured.across ? "diameter" : "radius"}
              options={[
                { id: "radius", label: "Radius" },
                { id: "diameter", label: "Diameter" },
              ]}
              onChange={(v) =>
                put("Change dimension", [{ ...measured, across: v === "diameter" }], "across")
              }
            />
          ) : null}
          {measured.type === "dimension" ? (
            <Segmented
              label="Direction"
              value={
                measured.kind === "aligned"
                  ? "aligned"
                  : measured.angle === 0
                    ? "level"
                    : measured.angle === 90
                      ? "upright"
                      : "other"
              }
              options={[
                { id: "level", label: "Level" },
                { id: "upright", label: "Upright" },
                { id: "aligned", label: "In line" },
              ]}
              onChange={(v) => {
                const { angle: _, ...rest } = measured;
                put(
                  "Change dimension",
                  [
                    v === "aligned"
                      ? { ...rest, kind: "aligned" }
                      : { ...rest, kind: "linear", angle: v === "level" ? 0 : 90 },
                  ],
                  "kind",
                );
              }}
            />
          ) : null}
        </>
      ) : null}
      {readings ? (
        <Segmented
          label="Measure"
          value={same(readings, (e) => e.kind) ?? "area"}
          options={[
            { id: "area", label: "Area" },
            { id: "length", label: "Length" },
          ]}
          onChange={(kind) => each("reading", "Change reading", "kind", (e) => ({ ...e, kind }))}
        />
      ) : null}
      {hatches ? (
        <>
          <Row label="Pattern">
            <HatchSelect
              value={same(hatches, (e) => e.pattern)}
              onChange={(pattern) =>
                each("hatch", "Change hatch", "pattern", (e) => ({ ...e, pattern }))
              }
            />
          </Row>
          {hatches.every((e) => e.pattern === "solid") ? null : (
            <Row>
              <PaperField
                label="Spacing on paper"
                prefix="Gap"
                least={0.2}
                most={100}
                value={same(hatches, (e) => e.spacing)}
                onChange={(spacing) =>
                  each("hatch", "Change hatch", "gap", (e) => ({ ...e, spacing }))
                }
              />
              <AngleField
                label="Hatch angle"
                prefix="Turn"
                value={same(hatches, (e) => e.angle)}
                onChange={(angle) => each("hatch", "Turn hatch", "turn", (e) => ({ ...e, angle }))}
              />
            </Row>
          )}
        </>
      ) : null}
      <Row label="Layer">
        <select
          className="input"
          aria-label="Layer"
          value={same(list, (e) => e.layer) ?? ""}
          onChange={(e) =>
            put(
              "Change layer",
              list.map((x) => ({ ...x, layer: e.target.value })),
              "layer",
            )
          }
        >
          {same(list, (e) => e.layer) === null ? <option value="">Mixed</option> : null}
          {d.layers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </Row>
      {shapes.length && !(one && piecesOf(one).length === 1 && one.type === "line") ? (
        <Readout label={closed.length === shapes.length ? "Length around" : "Length"}>
          {formatLength(length, d, true)}
        </Readout>
      ) : null}
      {area > 0 ? <Readout label="Area">{formatArea(area, d)}</Readout> : null}
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
    </PanelSection>
  );
}
