/** Plain signs that stand in for a logo until the real one takes their place. */
import type { Art, Ink } from "../art.ts";

export const petals = (a: Ink = "accent", b: Ink = a): Art => ({
  name: "Petal mark",
  width: 100,
  height: 100,
  parts: [
    { d: "M48 48L25 48A23 23 0 1 1 48 25Z", fill: a },
    { d: "M52 48L52 25A23 23 0 1 1 75 48Z", fill: b },
    { d: "M52 52L75 52A23 23 0 1 1 52 75Z", fill: a },
    { d: "M48 52L48 75A23 23 0 1 1 25 52Z", fill: b },
  ],
});

export const sunrise = (ink: Ink = "accent"): Art => ({
  name: "Sunrise mark",
  width: 100,
  height: 100,
  parts: [
    { d: "M8 50A42 42 0 0 1 92 50Z", fill: ink },
    { rect: [12, 56, 76, 8, 4], fill: ink },
    { rect: [22, 70, 56, 8, 4], fill: ink },
    { rect: [34, 84, 32, 8, 4], fill: ink },
  ],
});

export const leaves = (ink: Ink = "accent"): Art => ({
  name: "Leaf mark",
  width: 100,
  height: 100,
  parts: [
    { d: "M46 94L46 58A42 42 0 0 0 4 16L4 52A42 42 0 0 0 46 94Z", fill: ink },
    { d: "M54 94L54 48A42 42 0 0 1 96 6L96 52A42 42 0 0 1 54 94Z", fill: ink },
  ],
});
