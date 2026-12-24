import { createLucideIcon } from "lucide-react";

/** A square with a round hole: the usual sign for a layer mask. */
export const MaskIcon = createLucideIcon("layer-mask", [
  ["rect", { x: "3", y: "5", width: "18", height: "14", rx: "2", key: "a" }],
  ["circle", { cx: "12", cy: "12", r: "3.5", key: "b" }],
]);
