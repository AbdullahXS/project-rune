import { tokenVar } from "@rune/compiler";
import type { VectorAsset, VectorNode } from "@rune/document";
import type { ReactNode } from "react";

function paint(value: VectorNode["fill"]): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") return value;
  return tokenVar(value.token) ?? undefined;
}

function Shape({ asset, id }: { asset: VectorAsset; id: string }): ReactNode {
  const v = asset.nodes[id];
  if (!v || v.hidden) return null;
  const t = v.transform;
  const common = {
    fill: paint(v.fill),
    stroke: paint(v.stroke),
    strokeWidth: v.strokeWidth,
    opacity: v.opacity,
    strokeLinecap: v.strokeLinecap,
    strokeLinejoin: v.strokeLinejoin,
    fillRule: v.fillRule,
    transform: t
      ? `translate(${t.x} ${t.y}) rotate(${t.rotate}) scale(${t.scaleX} ${t.scaleY})`
      : undefined,
    // Drawn shapes are stretched to their box; their outline should not stretch with them.
    ...(asset.origin === "drawn" && { vectorEffect: "non-scaling-stroke" as const }),
  };
  switch (v.type) {
    case "group":
      return (
        <g {...common}>
          {v.children.map((c) => (
            <Shape key={c} asset={asset} id={c} />
          ))}
        </g>
      );
    case "path":
      return <path {...common} d={v.d} />;
    case "rect":
      return <rect {...common} x={v.x} y={v.y} width={v.width} height={v.height} rx={v.rx} />;
    case "ellipse":
      return <ellipse {...common} cx={v.cx} cy={v.cy} rx={v.rx} ry={v.ry} />;
    case "line":
      return <line {...common} x1={v.x1} y1={v.y1} x2={v.x2} y2={v.y2} />;
  }
}

/** Inline SVG built from the asset's structure; no markup from the asset is ever parsed. */
export function VectorSvg({ asset }: { asset: VectorAsset }) {
  return (
    <svg
      viewBox={asset.viewBox.join(" ")}
      preserveAspectRatio={asset.origin === "drawn" ? "none" : "xMidYMid meet"}
      width="100%"
      height="100%"
      overflow="visible"
      style={{ display: "block" }}
      // Rune draws round caps and joins; imported artwork keeps the SVG defaults.
      {...(asset.origin !== "imported" && {
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
      })}
      aria-hidden
      focusable="false"
    >
      {asset.rootIds.map((id) => (
        <Shape key={id} asset={asset} id={id} />
      ))}
    </svg>
  );
}
