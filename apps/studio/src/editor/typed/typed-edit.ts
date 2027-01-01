/**
 * A change in plain words, such as "make all headings 48". Fixed rules, no model: what is not
 * understood to the last word is not a change.
 */
import {
  type Operation,
  type RuneNode,
  resolveToken,
  type StyleKey,
  type StyleProps,
  StylePropsSchema,
} from "@rune/document";
import type { EditorState } from "../../store/editor-store.ts";
import { mergedStyle, resolveTarget } from "../inspector/style-target.ts";
import { viewRootId } from "../selection.ts";

export interface TypedEdit {
  title: string;
  /** What it is now, and what is left out. */
  detail: string;
  ops: Operation[];
}

interface Kind {
  one: string;
  many: string;
  is(node: RuneNode): boolean;
}
const kind = (one: string, type: RuneNode["type"], many = `${one}s`): Kind => ({
  one,
  many,
  is: (n) => n.type === type,
});
const level = (n: number): Kind => ({
  one: `H${n}`,
  many: `H${n}`,
  is: (node) => node.type === "heading" && node.props.level === n,
});
const KINDS: Record<string, Kind> = {
  heading: kind("heading", "heading"),
  title: kind("heading", "heading"),
  text: kind("text", "text"),
  paragraph: kind("text", "text"),
  button: kind("button", "button"),
  link: kind("link", "link"),
  image: kind("image", "image"),
  picture: kind("image", "image"),
  photo: kind("image", "image"),
  section: kind("section", "section"),
  frame: kind("frame", "frame"),
  box: kind("frame", "frame"),
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`h${n}`, level(n)])),
};
const kindOf = (word: string): Kind | undefined =>
  [word, word.replace(/s$/, ""), word.replace(/es$/, "")]
    .filter((w) => Object.hasOwn(KINDS, w))
    .map((w) => KINDS[w])[0];

const WORDS = new Set(["heading", "text", "link", "button"]);
const HOLDERS = new Set(["section", "frame"]);
const PAINTED = new Set(["heading", "text", "link", "button", "section", "frame"]);

interface Property {
  key: StyleKey;
  name: string;
  on: (type: string) => boolean;
  range?: readonly [number, number];
  /** Written with %. */
  share?: true;
}
const SIZE: Property = {
  ...{ key: "fontSize", name: "Size", range: [6, 400] },
  on: (t) => WORDS.has(t),
};
const PROPERTIES: Record<string, Property> = {
  size: SIZE,
  weight: { key: "fontWeight", name: "Weight", on: (t) => WORDS.has(t), range: [100, 900] },
  colour: { key: "color", name: "Colour", on: (t) => WORDS.has(t) },
  background: { key: "backgroundColor", name: "Background", on: (t) => PAINTED.has(t) },
  radius: {
    ...{ key: "borderRadius", name: "Radius", range: [0, 1000] },
    on: (t) => t === "image" || PAINTED.has(t),
  },
  opacity: { key: "opacity", name: "Opacity", on: () => true, range: [0, 100], share: true },
  gap: { key: "gap", name: "Gap", on: (t) => HOLDERS.has(t), range: [0, 1000] },
};
const SAME: Record<string, string> = {
  color: "colour",
  corner: "radius",
  corners: "radius",
  fill: "background",
};
/** One word that says both what changes and to what. */
const WHOLE: Record<string, readonly [Property, string | number]> = {
  bold: [PROPERTIES.weight!, 700],
  ...Object.fromEntries(
    ["left", "center", "centre", "right"].map((side) => [
      side,
      [
        { key: "textAlign", name: "Align", on: (t: string) => WORDS.has(t) } as Property,
        side === "centre" ? "center" : side,
      ] as const,
    ]),
  ),
};
const FILLER = new Set(
  "make set change turn give all every the a an to of in on with this page and align".split(" "),
);
const EVERYWHERE = /\b(?:everywhere|on (?:all|every) pages?|in the whole (?:design|project))\b/;
const BASIC: Record<string, string> = { black: "#000000", white: "#ffffff" };

/** A colour of the design by its name, or a hex colour. */
function colourOf(word: string, dna: EditorState["doc"]["dna"]) {
  const key = Object.keys(dna.color).find((k) => k.toLowerCase() === word);
  if (key) return { token: `color.${key}` };
  if (Object.hasOwn(BASIC, word)) return BASIC[word];
  if (/^#[0-9a-f]{6}$/.test(word)) return word;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(word);
  return short
    ? `#${short
        .slice(1)
        .map((c) => c + c)
        .join("")}`
    : null;
}

interface Read {
  kind: Kind | null;
  property: Property;
  value: unknown;
  written: string;
}

/** The sentence taken apart, or null when a word is left that means nothing here. */
function parse(typed: string, dna: EditorState["doc"]["dna"]): Read | { problem: string } | null {
  let found: Kind | null = null;
  let property: Property | null = null;
  let whole: string | number | null = null;
  let given: string | null = null;
  for (const word of typed.split(/\s+/)) {
    if (!word || FILLER.has(word)) continue;
    const name = SAME[word] ?? word;
    const isKind = kindOf(word);
    if (Object.hasOwn(PROPERTIES, name) && !property) property = PROPERTIES[name]!;
    else if (Object.hasOwn(WHOLE, word) && !property && whole === null)
      [property, whole] = WHOLE[word]!;
    else if (isKind && !found) found = isKind;
    else if (given === null) given = word;
    else return null;
  }
  if (whole !== null) {
    return given === null
      ? {
          kind: found,
          property: property!,
          value: whole,
          written: property!.name === "Align" ? String(whole) : "bold",
        }
      : null;
  }
  if (given === null) return null;
  const number = /^(-?\d+(?:\.\d+)?)(px|%)?$/.exec(given);
  // A number alone is a size, for something that is written.
  if (!property && number && number[2] !== "%" && found) property = SIZE;
  if (!property) return null;
  if (!property.range) {
    const colour = colourOf(given, dna);
    return colour ? { kind: found, property, value: colour, written: given } : null;
  }
  if (!number || (number[2] === "%") !== Boolean(property.share)) return null;
  const value = Number(number[1]);
  const [least, most] = property.range;
  const unit = property.share ? "%" : "";
  if (value < least || value > most || (property.key === "fontWeight" && value % 100)) {
    const steps = property.key === "fontWeight" ? " in steps of 100" : "";
    return { problem: `${property.name} goes from ${least} to ${most}${unit}${steps}.` };
  }
  return {
    kind: found,
    property,
    value: property.share ? value / 100 : value,
    written: `${value}${unit}`,
  };
}

/** What an element has now, as it is written in the sentence. */
function nowOf(state: EditorState, node: RuneNode, { key, share }: Property): unknown {
  const style = mergedStyle(node.style, state.viewport);
  const own = style[key];
  if (own !== undefined) return share ? `${Math.round(Number(own) * 100)}%` : own;
  const token = style.textStyle && resolveToken(state.doc.dna, style.textStyle.token);
  const text = token as { size?: number; weight?: number } | undefined;
  return key === "fontSize" ? text?.size : key === "fontWeight" ? text?.weight : undefined;
}

/** The colour lies under something else and cannot be seen. */
const covered = (style: StyleProps, key: StyleKey): boolean =>
  key === "color"
    ? Boolean(style.textGradient) && style.textGradient !== "none"
    : key === "backgroundColor" &&
      Boolean(style.backgroundLayers?.length || style.backgroundGradient || style.backgroundAsset);

const CORNERS = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const;
/** Corners with a radius of their own, which wins over the one for all. */
const cornersOf = (style: StyleProps, key: StyleKey) =>
  key === "borderRadius" ? CORNERS.filter((corner) => style[corner] !== undefined) : [];

const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);
const ON = { desktop: "", tablet: ", on tablets", mobile: ", on phones" } as const;

/** The change these words ask for, why it cannot be, or null when they ask for none. */
export function typedEdit(
  state: EditorState,
  typed: string,
): TypedEdit | { problem: string } | null {
  const { doc, viewport } = state;
  const said = typed.toLowerCase().trim();
  const everywhere = EVERYWHERE.test(said);
  const read = parse(said.replace(EVERYWHERE, " "), doc.dna);
  if (!read || "problem" in read) return read;
  const { kind: wanted, property, value, written } = read;
  const nodes: RuneNode[] = [];
  if (!wanted) {
    if (everywhere) return null;
    nodes.push(...state.selected.flatMap((id) => doc.nodes[id] ?? []));
    if (nodes.length === 0) {
      return { problem: `Select something first, or name it, as in “headings ${said}”.` };
    }
  } else if (everywhere) {
    nodes.push(...Object.values(doc.nodes).filter(wanted.is));
  } else {
    const visit = (id: string) => {
      const node = doc.nodes[id];
      if (!node) return;
      if (wanted.is(node)) nodes.push(node);
      node.children.forEach(visit);
    };
    visit(viewRootId(state));
  }
  const place = everywhere ? "in the whole design" : "on this page";
  if (nodes.length === 0) return { problem: `There are no ${wanted!.many} ${place}.` };
  const able = nodes.filter((n) => property.on(n.type));
  if (able.length === 0) {
    const who = wanted ? `${capital(wanted.many)} have` : "The selection has";
    return { problem: `${who} no ${property.name.toLowerCase()} to change.` };
  }
  const set = { [property.key]: value } as StyleProps;
  if (!StylePropsSchema.safeParse(set).success) return { problem: "That value is not possible." };
  const free = able.filter((n) => !n.locked);
  const locked = able.length - free.length;
  const open = free.filter((n) => !covered(mergedStyle(n.style, viewport), property.key));
  const hidden = free.length - open.length;
  const target = resolveTarget(viewport, false);
  const same = JSON.stringify(value);
  const changing = open.filter((n) => {
    const style = mergedStyle(n.style, viewport);
    return (
      JSON.stringify(style[property.key]) !== same || cornersOf(style, property.key).length > 0
    );
  });
  const stays = [
    locked && `${locked} ${locked === 1 ? "is locked and stays" : "are locked and stay"}.`,
    hidden &&
      `${hidden} ${hidden === 1 ? "has a gradient or picture and stays" : "have a gradient or picture and stay"}.`,
  ]
    .filter(Boolean)
    .join(" ");
  if (changing.length === 0) return { problem: stays || "It is like that already." };
  const count = changing.length;
  const who = wanted
    ? `${count} ${count === 1 ? wanted.one : wanted.many} ${place}`
    : "the selection";
  const now = [...new Set(changing.map((n) => nowOf(state, n, property)))]
    .filter((v) => typeof v === "number" || typeof v === "string")
    .sort((a, b) => Number(a) - Number(b));
  const was =
    now.length === 0
      ? ""
      : `Now ${now.length > 3 ? `${now[0]} to ${now.at(-1)}` : now.join(", ").replace(/, ([^,]*)$/, " and $1")}.`;
  return {
    title: `${property.name} ${written} for ${who}${ON[viewport]}`,
    detail: [was, stays].filter(Boolean).join(" "),
    ops: changing.map((n) => {
      const unset = cornersOf(n.style[target] ?? {}, property.key);
      return {
        type: "node.updateStyle",
        params: { nodeId: n.id, target, set, ...(unset.length > 0 && { unset }) },
      };
    }),
  };
}
