import { isTokenRef, type MotionSpec, parseTokenPath, type RuneDocument } from "@rune/document";
import { compileStyleProps } from "./style-css.ts";

/**
 * Motion presets -> CSS plus one tiny script (ADR-0012).
 * Content is visible by default: the hidden start state only exists while the script has marked the
 * page (`html.rm`), on screen, with no reduced-motion preference. Keyframes animate the individual
 * `translate`/`scale`/`rotate` properties so they compose with a node's own `transform`.
 */

type Entrance = NonNullable<MotionSpec["entrance"]>;

const FACTOR = { none: 0, subtle: 1, expressive: 1.75 } as const;
const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const KEYWORDS = ["linear", "ease", "ease-in", "ease-out", "ease-in-out"];
const LOOP_MS = { float: 4000, pulse: 2400, spin: 8000, sway: 5000 } as const;

export const MOTION_SCRIPT =
  '(function(){var d=document,r=d.documentElement;if(!window.IntersectionObserver||matchMedia("(prefers-reduced-motion: reduce)").matches)return;r.classList.add("rm");var o=new IntersectionObserver(function(l){l.forEach(function(e){if(e.isIntersecting){e.target.classList.add("rm-in");o.unobserve(e.target)}})});function go(){d.querySelectorAll(".rm-e").forEach(function(e){o.observe(e)})}d.readyState==="loading"?d.addEventListener("DOMContentLoaded",go):go()})();\n';

export interface MotionOutput {
  css: string;
  /** Classes the renderer must add, by node id (export mode only). */
  classes: Map<string, string[]>;
  needsScript: boolean;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

function duration(value: unknown, fallback: number): string {
  if (finite(value) && value >= 0) return `${Math.round(value)}ms`;
  if (isTokenRef(value)) {
    const parsed = parseTokenPath(value.token);
    if (parsed?.group === "duration") return `var(--duration-${parsed.key})`;
  }
  return `${fallback}ms`;
}

function durationMs(doc: RuneDocument, value: unknown, fallback: number): number {
  if (finite(value) && value >= 0) return value;
  const parsed = isTokenRef(value) ? parseTokenPath(value.token) : null;
  return parsed?.group === "duration" ? (doc.dna.duration[parsed.key] ?? fallback) : fallback;
}

function easing(value: unknown): string {
  if (typeof value === "string" && KEYWORDS.includes(value)) return value;
  if (isTokenRef(value)) {
    const parsed = parseTokenPath(value.token);
    if (parsed?.group === "easing") return `var(--easing-${parsed.key})`;
  }
  return EASE_OUT;
}

const entranceFrom = (preset: Entrance["preset"], f: number): string =>
  ({
    fade: "opacity:0",
    rise: `opacity:0;translate:0 ${round(24 * f)}px`,
    drop: `opacity:0;translate:0 ${round(-24 * f)}px`,
    "slide-left": `opacity:0;translate:${round(32 * f)}px 0`,
    "slide-right": `opacity:0;translate:${round(-32 * f)}px 0`,
    scale: `opacity:0;scale:${round(1 - 0.06 * f)}`,
    blur: `opacity:0;filter:blur(${round(8 * f)}px)`,
  })[preset];

const loopFrames = (preset: keyof typeof LOOP_MS, f: number): string =>
  ({
    float: `50%{translate:0 ${round(-10 * f)}px}`,
    pulse: `50%{scale:${round(1 + 0.04 * f)}}`,
    spin: "to{rotate:360deg}",
    sway: `0%,100%{rotate:${round(-2 * f)}deg}50%{rotate:${round(2 * f)}deg}`,
  })[preset];

/** The project's intensity, made weaker or stronger for one effect. */
const amountOf = (f: number, strength: number | undefined) =>
  f * (finite(strength) ? Math.min(3, Math.max(0.25, strength)) : 1);
/** Two elements with the same movement at another strength need keyframes of their own. */
const nameOf = (preset: string, strength: number | undefined) =>
  finite(strength) && strength !== 1
    ? `rm-${preset}-${Math.round(strength * 100)}`
    : `rm-${preset}`;

interface Reveal {
  id: string;
  animation: string;
}

/** `nodeIds` must be in stylesheet order (see `pageNodeIds`). */
export function compileMotion(
  doc: RuneDocument,
  nodeIds: readonly string[],
  options: { mode: "canvas" | "export" },
): MotionOutput {
  const f = FACTOR[doc.dna.motion.intensity] ?? 0;
  const base = f;
  const classes = new Map<string, string[]>();
  const empty = { css: "", classes, needsScript: false };
  if (f === 0) return empty;
  const full = options.mode === "export";
  const keyframes = new Map<string, string>();
  const rules: string[] = [];
  const scrolls = new Map<string, string>();
  const reveals = new Map<string, Reveal>();
  const loops = new Map<string, string>();
  const reveal = (id: string, name: string, frames: string, timing: string) => {
    keyframes.set(name, `@keyframes ${name}{from{${frames}}}`);
    reveals.set(id, { id, animation: `${name} ${timing} backwards` });
  };

  for (const id of nodeIds) {
    const node = doc.nodes[id];
    const motion = node?.motion;
    if (!node || !motion) continue;
    const sel = `.r-${id}`;

    const entrance = full ? motion.entrance : undefined;
    if (entrance) {
      const name = nameOf(entrance.preset, entrance.strength);
      const frames = entranceFrom(entrance.preset, amountOf(f, entrance.strength));
      const delay = finite(entrance.delay) ? entrance.delay : 0;
      const stagger = finite(entrance.stagger) ? entrance.stagger : 0;
      const timing = (ms: number) =>
        `${duration(entrance.duration, 600)} ${easing(entrance.easing)} ${Math.round(ms)}ms`;
      // Staggered entrances move the children one after another instead of the container.
      const children = node.children.filter((c) => !doc.nodes[c]?.hidden);
      if (stagger > 0 && children.length > 0) {
        children.forEach((child, i) => {
          if (!doc.nodes[child]?.motion?.entrance) {
            reveal(child, name, frames, timing(delay + i * stagger));
          }
        });
      } else reveal(id, name, frames, timing(delay));
    }

    if (motion.hover) {
      const { preset } = motion.hover;
      const f = amountOf(base, motion.hover.strength);
      const accent = Object.entries(doc.dna.color).find(([, c]) => c.role === "accent")?.[0];
      const effect = {
        lift: `translate:0 ${round(-4 * f)}px`,
        grow: `scale:${round(1 + 0.04 * f)}`,
        shrink: `scale:${round(1 - 0.03 * f)}`,
        glow: `filter:drop-shadow(0 0 ${round(12 * f)}px ${accent ? `var(--color-${accent})` : "currentColor"})`,
        tilt: `rotate:${round(-2 * f)}deg`,
        brighten: `filter:brightness(${round(1 + 0.1 * f)})`,
      }[preset];
      const time = `${duration(motion.hover.duration, 200)} ${easing(motion.hover.easing)}`;
      const own = compileStyleProps({ transition: node.style.base.transition }).find((d) =>
        d.startsWith("transition:"),
      );
      const list = [
        ...(own ? [own.slice("transition:".length)] : []),
        ...["translate", "scale", "rotate", "filter"].map((p) => `${p} ${time}`),
      ];
      rules.push(`${sel}{transition:${list.join(", ")};}`, `${sel}:hover{${effect};}`);
    }

    // The canvas keeps elements still while they are being edited: no loops, no scroll effects.
    if (!full) continue;
    if (motion.loop) {
      const { preset } = motion.loop;
      const name = nameOf(preset, motion.loop.strength);
      const frames = loopFrames(preset, amountOf(f, motion.loop.strength));
      keyframes.set(name, `@keyframes ${name}{${frames}}`);
      const curve = preset === "spin" ? "linear" : "ease-in-out";
      const animation = `${name} ${duration(motion.loop.duration, LOOP_MS[preset])} ${curve} infinite`;
      loops.set(id, animation);
      rules.push(`${sel}{animation:${animation};}`);
    }
    const scroll = motion.scroll;
    if (scroll) {
      const amount = Math.max(0, Math.min(1, scroll.intensity));
      if (scroll.preset === "reveal") {
        if (!reveals.has(id)) {
          const name = `rm-reveal-${id}`;
          const frames = `opacity:0;translate:0 ${round(48 * amount * f)}px`;
          reveal(id, name, frames, `700ms ${EASE_OUT} 0ms`);
        }
      } else {
        const name = `rm-scroll-${id}`;
        const distance = round(48 * amount * f);
        const faded = `filter:opacity(${round(1 - 0.8 * amount)})`;
        keyframes.set(
          name,
          scroll.preset === "parallax"
            ? `@keyframes ${name}{from{translate:0 ${distance}px}to{translate:0 ${-distance}px}}`
            : `@keyframes ${name}{0%,100%{${faded}}30%,70%{filter:opacity(1)}}`,
        );
        scrolls.set(id, name);
      }
    }
  }

  // A scroll effect is added on top of the loop and entrance animations (`animation-composition`),
  // so one element can have all three although they move the same properties.
  const scrollRules: string[] = [];
  const combine = (selector: string, earlier: string[], scroll: string, paused: boolean) => {
    const each = (value: string, last: string) => [...earlier.map(() => value), last].join(", ");
    const state = paused ? `animation-play-state:${each("paused", "running")};` : "";
    scrollRules.push(
      `${selector}{animation:${[...earlier, `${scroll} linear both`].join(", ")};animation-timeline:${each("auto", "view()")};animation-composition:${each("replace", "add")};${state}}`,
    );
  };
  const running: string[] = [];
  for (const { id, animation } of reveals.values()) {
    const loop = loops.get(id);
    const sel = `.rm .r-${id}`;
    const list = [...(loop ? [loop] : []), animation];
    rules.push(`${sel}.rm-e{animation:${list.join(", ")};animation-play-state:paused;}`);
    // After the scroll rules, which reset the play state with the same specificity.
    running.push(`${sel}.rm-in{animation-play-state:running;}`);
    classes.set(id, ["rm-e"]);
  }
  for (const [id, scroll] of scrolls) {
    const loop = loops.get(id);
    const reveal = reveals.get(id);
    combine(`.r-${id}`, loop ? [loop] : [], scroll, false);
    if (reveal) {
      const list = [...(loop ? [loop] : []), reveal.animation];
      combine(`.rm .r-${id}.rm-e`, list, scroll, true);
    }
  }
  if (scrollRules.length > 0) {
    rules.push(`@supports (animation-timeline:view()){\n${scrollRules.join("\n")}\n}`);
  }
  rules.push(...running);
  if (rules.length === 0) return empty;
  const css = [
    "@media screen and (prefers-reduced-motion:no-preference){",
    ...keyframes.values(),
    ...rules,
    "}",
  ].join("\n");
  return { css, classes, needsScript: reveals.size > 0 };
}

/**
 * CSS that plays the entrance (or scroll reveal) once, for the studio's preview button. Inject it
 * into the canvas, then remove it after `durationMs`; re-inserting it replays.
 */
export function motionPreview(
  doc: RuneDocument,
  nodeIds: readonly string[],
): { css: string; durationMs: number } {
  const full = compileMotion(doc, nodeIds, { mode: "export" });
  const frames: string[] = [];
  const rules: string[] = [];
  let total = 0;
  const f = FACTOR[doc.dna.motion.intensity] ?? 0;
  for (const id of full.classes.keys()) {
    const match = new RegExp(`\\.rm \\.r-${id}\\.rm-e\\{animation:([^;]+);`).exec(full.css);
    if (!match || f === 0) continue;
    rules.push(`.r-${id}{animation:${match[1]};}`);
    const own = doc.nodes[id]?.motion?.entrance;
    const parent = doc.nodes[doc.nodes[id]?.parentId ?? ""];
    const spec = own ?? parent?.motion?.entrance;
    const delay = Number(/ (\d+)ms backwards$/.exec(match[1] ?? "")?.[1] ?? 0);
    total = Math.max(total, delay + durationMs(doc, spec?.duration, spec ? 600 : 700));
  }
  for (const line of full.css.split("\n")) if (line.startsWith("@keyframes")) frames.push(line);
  if (rules.length === 0) return { css: "", durationMs: 0 };
  return {
    css: `@media (prefers-reduced-motion:no-preference){\n${[...frames, ...rules].join("\n")}\n}`,
    durationMs: total,
  };
}
