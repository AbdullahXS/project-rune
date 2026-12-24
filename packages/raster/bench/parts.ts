import { adjuster, neutral } from "../src/adjust.ts";
import { blendInto } from "../src/blend.ts";
import { toBytes, toFloat } from "../src/compose.ts";

const n = 1_500_000;
const bytes = new Uint8ClampedArray(n * 4).map((_, i) => ((i & 3) === 3 ? 255 : (i * 7919) >> 5));
const t = (name: string, f: () => unknown) => {
  for (let i = 0; i < 2; i++) f();
  const a = performance.now();
  for (let i = 0; i < 3; i++) f();
  console.log(name.padEnd(20), ((performance.now() - a) / 3).toFixed(1), "ms for 1.5 MP");
};
t("slice", () => bytes.slice());
t("toFloat", () => toFloat(bytes));
const px = toFloat(bytes);
t("toBytes", () => toBytes(px));
const o = { opacity: 1, mask: null, x: 0, y: 0, width: 1500 };
t("over empty", () => blendInto(new Float32Array(n * 4), px, { ...o, mode: "normal" }));
const d = px.slice();
t("over full", () => blendInto(d, px, { ...o, mode: "normal", opacity: 0.5 }));
for (const m of ["multiply", "overlay", "soft-light", "luminosity"] as const)
  t(m, () => blendInto(d, px, { ...o, mode: m }));
for (const a of ["exposure", "curves", "hue", "vibrance", "selective", "colour-balance"] as const) {
  const f = adjuster(neutral(a));
  t(a, () => f(px));
}
