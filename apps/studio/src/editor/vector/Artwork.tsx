/** The artwork as React SVG elements, with a wider invisible outline behind thin strokes. */
import { isTokenRef, type VectorAsset, type VectorNode, type VisualDNA } from "@rune/document";
import { useId } from "react";
import { GradientDef } from "../canvas/VectorSvg.tsx";

export function colorOf(dna: VisualDNA, paint: VectorNode["fill"], fallback: string): string {
  if (paint === undefined) return fallback;
  if (isTokenRef(paint)) return dna.color[paint.token.replace(/^color\./, "")]?.value ?? fallback;
  return paint;
}

const transformOf = (t: VectorNode["transform"]) =>
  t ? `translate(${t.x} ${t.y}) rotate(${t.rotate}) scale(${t.scaleX} ${t.scaleY})` : undefined;

function Shape({ node, props }: { node: VectorNode; props: React.SVGProps<SVGElement> }) {
  const p = props as object;
  switch (node.type) {
    case "path":
      return <path d={node.d} {...p} />;
    case "rect":
      return (
        <rect x={node.x} y={node.y} width={node.width} height={node.height} rx={node.rx} {...p} />
      );
    case "ellipse":
      return <ellipse cx={node.cx} cy={node.cy} rx={node.rx} ry={node.ry} {...p} />;
    case "line":
      return <line x1={node.x1} y1={node.y1} x2={node.x2} y2={node.y2} {...p} />;
    default:
      return null;
  }
}

export function Artwork({
  asset,
  dna,
  hitWidth,
}: {
  asset: VectorAsset;
  dna: VisualDNA;
  /** Width of the invisible outline that makes thin shapes easy to click, in screen pixels. */
  hitWidth: number;
}) {
  const prefix = `rg-${useId().replace(/\W/g, "")}-`;
  const draw = (id: string): React.ReactNode => {
    const node = asset.nodes[id];
    if (!node || node.hidden) return null;
    const attrs: React.SVGProps<SVGElement> = {
      fill: node.fillGradient
        ? `url(#${prefix}${id})`
        : node.fill === undefined
          ? undefined
          : colorOf(dna, node.fill, "none"),
      stroke: node.stroke === undefined ? undefined : colorOf(dna, node.stroke, "none"),
      strokeWidth: node.strokeWidth,
      strokeLinecap: node.strokeLinecap,
      strokeLinejoin: node.strokeLinejoin,
      fillRule: node.fillRule,
      opacity: node.opacity,
    };
    if (node.type === "group") {
      return (
        <g key={id} data-vid={id} transform={transformOf(node.transform)} {...(attrs as object)}>
          {node.children.map(draw)}
        </g>
      );
    }
    return (
      <g key={id} data-vid={id} transform={transformOf(node.transform)}>
        <Shape
          node={node}
          props={{
            fill: "none",
            stroke: "transparent",
            strokeWidth: hitWidth,
            vectorEffect: "non-scaling-stroke",
            pointerEvents: "stroke",
          }}
        />
        <Shape node={node} props={attrs} />
      </g>
    );
  };
  const rounded = asset.origin !== "imported" ? "round" : undefined;
  return (
    <g strokeLinecap={rounded} strokeLinejoin={rounded}>
      <defs>
        {Object.values(asset.nodes)
          .filter((n) => n.fillGradient && !n.hidden)
          .map((n) => (
            <GradientDef
              key={n.id}
              asset={asset}
              id={n.id}
              gradientId={`${prefix}${n.id}`}
              paintOf={(color) => colorOf(dna, color, "transparent")}
            />
          ))}
      </defs>
      {asset.rootIds.map(draw)}
    </g>
  );
}
