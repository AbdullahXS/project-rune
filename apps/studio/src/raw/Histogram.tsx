/** How much of the picture is dark or bright, for each colour. */
import { useMemo } from "react";
import type { RawPixels } from "./protocol.ts";

const BINS = 128;

function shapes(picture: RawPixels): string[] {
  const { pixels } = picture;
  const counts = [0, 1, 2].map(() => new Float64Array(BINS));
  // Every third pixel tells enough.
  for (let i = 0; i < pixels.length; i += 12) {
    for (let c = 0; c < 3; c++) {
      const bin = counts[c] as Float64Array;
      const at = (pixels[i + c] as number) >> 1;
      bin[at] = (bin[at] as number) + 1;
    }
  }
  // The ends may tower over everything else, so they do not set the height.
  const inner = counts.flatMap((c) => [...c.subarray(2, BINS - 2)]);
  const top = Math.max(1, ...inner);
  return counts.map((c) => {
    const points = [...c].map(
      (n, i) => `${i},${(40 - Math.min(40, 40 * Math.sqrt(n / top))).toFixed(1)}`,
    );
    return `M0,40 L${points.join(" L")} L${BINS - 1},40 Z`;
  });
}

export function Histogram({ picture }: { picture: RawPixels | null }) {
  const paths = useMemo(() => (picture ? shapes(picture) : []), [picture]);
  return (
    <svg
      className="rw-histogram"
      viewBox={`0 0 ${BINS - 1} 40`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Histogram"
    >
      {["red", "green", "blue"].map((name, i) => (
        <path key={name} data-colour={name} d={paths[i] ?? ""} />
      ))}
    </svg>
  );
}
