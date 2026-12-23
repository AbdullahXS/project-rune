import type { Composition, LayerOf } from "@rune/document";
import { RefreshCw } from "lucide-react";
import { IconButton } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { rectPath } from "../geometry.ts";
import { layerProps, type Prop } from "../properties.ts";
import { newSeed, type ShapeOperator, toggleOperator } from "../type-edits.ts";
import { PaintSwitches } from "./PaintSwitches.tsx";
import { Line, PropLine, Section, Select, Toggle } from "./parts.tsx";

const SHAPES = [
  ["rect", "Rectangle"],
  ["ellipse", "Ellipse"],
  ["polygon", "Polygon"],
  ["star", "Star"],
  ["path", "Path"],
] as const;

const OPERATORS: [ShapeOperator, string][] = [
  ["trim", "Trim path"],
  ["dash", "Dashes"],
  ["wiggle", "Wiggle"],
  ["repeat", "Repeat"],
];

export function ShapeSection({ comp, layer }: { comp: Composition; layer: LayerOf<"shape"> }) {
  const session = useSession();
  const p = layer.props;
  const all = layerProps(layer).filter((q) => q.group === "Shape");
  const under = (kind: string) => all.filter((q) => q.path.startsWith(`props.${kind}.`));
  const line = (q: Prop) => <PropLine key={q.path} layerId={layer.id} prop={q} />;
  const own = all.filter((q) => !OPERATORS.some(([k]) => q.path.startsWith(`props.${k}.`)));

  const changeShape = (shape: string) => {
    const [w, h] = p.size.v;
    session.run(
      [
        ...(shape === "path" && !p.path
          ? [
              setOp(comp, layer.id, "props.path", {
                v: rectPath({ x: -w / 2, y: -h / 2, width: w, height: h }),
              }),
            ]
          : []),
        setOp(comp, layer.id, "props.shape", shape),
      ],
      "Shape",
    );
  };

  return (
    <>
      <Section label="Shape" title="Shape">
        <Select
          label="Shape"
          value={p.shape}
          options={SHAPES}
          onChange={changeShape}
          disabled={layer.locked}
        />
        {own.map(line)}
        <PaintSwitches comp={comp} layer={layer} />
      </Section>
      <Section label="Shape operators" title="Operators">
        {OPERATORS.map(([kind, label]) => (
          <div key={kind} className="ci-item">
            <Line label={label}>
              <Toggle
                label={label}
                value={Boolean(p[kind])}
                onChange={(v) => session.run(toggleOperator(session.comp(), layer, kind, v), label)}
                disabled={layer.locked}
              />
              {kind === "wiggle" && p.wiggle ? (
                <IconButton
                  icon={RefreshCw}
                  label="New wiggle"
                  isDisabled={Boolean(layer.locked)}
                  onPress={() =>
                    session.run(
                      [setOp(comp, layer.id, "props.wiggle.seed", newSeed(p.wiggle?.seed))],
                      "New wiggle",
                    )
                  }
                />
              ) : null}
            </Line>
            {under(kind).map(line)}
          </div>
        ))}
      </Section>
    </>
  );
}
