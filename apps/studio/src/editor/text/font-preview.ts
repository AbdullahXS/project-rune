/** Loads families to show them in themselves, a few at a time and only those in view. */
import { fontSource } from "../../features/fonts.ts";
import { fontsHref } from "../dna/fonts-loader.ts";
import { type Family, nearestWeight } from "./fonts.ts";

const asked = new Set<string>();
let queue: { family: string; weights: number[] }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function send() {
  const href = fontsHref(queue);
  queue = [];
  if (!href) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = fontSource(href);
  link.dataset.runeFonts = "";
  document.head.append(link);
}

export function loadFamily(family: Pick<Family, "family" | "source" | "weights">, all = false) {
  if (family.source !== "google") return;
  const weights = (all ? [...family.weights] : [nearestWeight(family.weights, 400)]).filter(
    (w) => !asked.has(`${family.family}:${w}`),
  );
  if (weights.length === 0) return;
  for (const w of weights) asked.add(`${family.family}:${w}`);
  queue.push({ family: family.family, weights });
  clearTimeout(timer);
  timer = setTimeout(send, 60);
}
