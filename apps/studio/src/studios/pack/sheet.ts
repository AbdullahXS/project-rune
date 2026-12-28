/** Copies of a flat box on the sheet of a press, as an SVG in millimetres. */
import {
  boundsOf,
  type Dieline,
  dielineAsset,
  footprint,
  type LayerId,
  type Nest,
} from "@rune/dielines";
import { sequentialIds } from "@rune/document";
import { svgText } from "../../create/svg.ts";

const none = () => undefined;

export function sheetSvg(
  d: Dieline,
  hidden: ReadonlySet<LayerId>,
  sheet: { width: number; height: number; gap: number },
  { copies }: Nest,
): string {
  const text = svgText(dielineAsset(d, hidden, sequentialIds("s")), none);
  const inner = text.slice(text.indexOf(">", text.indexOf("<svg")) + 1, text.lastIndexOf("</svg>"));
  // Where the nesting measures from: the bleed with half a gap around it.
  const ring = boundsOf(footprint(d, sheet.gap));
  const [w, h] = [ring.width, ring.height];
  const [dx, dy] = [d.frame.x - ring.x, d.frame.y - ring.y];
  const turned = {
    0: "",
    90: `translate(${h} 0)rotate(90)`,
    180: `translate(${w} ${h})rotate(180)`,
    270: `translate(0 ${w})rotate(270)`,
  };
  const groups = copies.map(
    (c) =>
      `<g transform="translate(${c.x.toFixed(3)} ${c.y.toFixed(3)})${turned[c.turn]}translate(${dx.toFixed(3)} ${dy.toFixed(3)})">${inner}</g>`,
  );
  const { width, height } = sheet;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">${groups.join("")}</svg>`;
}
