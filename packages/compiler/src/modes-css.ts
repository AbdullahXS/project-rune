/** Token modes as CSS: an element in a mode redefines the custom properties for what is in it. */
import {
  actionsOf,
  dnaInModes,
  type ModeChoice,
  type RuneDocument,
  type RuneNode,
  TOKEN_GROUPS,
  type VisualDNA,
  variedTokens,
} from "@rune/document";
import { tokenDeclarations } from "./tokens-css.ts";

type ModeDoc = Pick<RuneDocument, "dna" | "modeGroups">;

const roleKey = (dna: VisualDNA, role: string) =>
  Object.keys(dna.color)
    .sort()
    .find((key) => dna.color[key]?.role === role);

interface ModeTokens {
  decls: string[];
  /** Whether the page's own text colour or typeface is among them. */
  ink: boolean;
  face: boolean;
}

/** Every token of the chosen groups, also those at their base value: this undoes an outer mode. */
function modeTokens(doc: ModeDoc, choice: ModeChoice): ModeTokens {
  const out: ModeTokens = { decls: [], ink: false, face: false };
  const inkKey = roleKey(doc.dna, "text");
  for (const groupId of Object.keys(choice).sort()) {
    const group = doc.modeGroups?.[groupId];
    if (!group) continue;
    const dna = dnaInModes(doc, { [groupId]: choice[groupId] as string });
    const varied = variedTokens(group).filter(([name, key]) => Object.hasOwn(doc.dna[name], key));
    const part = Object.fromEntries(
      TOKEN_GROUPS.map((name) => [
        name,
        Object.fromEntries(
          varied.flatMap(([g, key]) =>
            g === name ? [[key, (dna[name] as Record<string, unknown>)[key]]] : [],
          ),
        ),
      ]),
    ) as unknown as VisualDNA;
    out.decls.push(...tokenDeclarations(part));
    // A text style took its typeface where the document begins, so it has to be told again.
    const again = Object.entries(dna.text).filter(
      ([key, text]) => !Object.hasOwn(part.text, key) && Object.hasOwn(part.font, text.font),
    );
    for (const [key, text] of again.sort(([a], [b]) => (a < b ? -1 : 1))) {
      out.decls.push(`--text-${key}-font:var(--font-${text.font});`);
    }
    out.ink ||= inkKey !== undefined && Object.hasOwn(part.color, inkKey);
    out.face ||= Object.hasOwn(part.text, "body") || again.some(([key]) => key === "body");
  }
  return out;
}

const plain = (decls: string[]) => decls.map((d) => d.replace(/;$/, ""));

/** Declarations for the rule of an element with modes of its own. */
export function modeDeclarations(
  doc: ModeDoc & Pick<RuneDocument, "nodes" | "components">,
  node: RuneNode,
): string[] {
  if (!node.modes || !doc.modeGroups) return [];
  const { decls, ink, face } = modeTokens(doc, node.modes);
  // Inherited text was coloured outside. Only a component's own choice of colour stands above it.
  const root =
    node.type === "instance"
      ? doc.nodes[doc.components?.[node.props.componentId]?.rootId ?? ""]?.style.base
      : undefined;
  const inkKey = roleKey(doc.dna, "text");
  return [
    ...plain(decls),
    ...(ink && !root?.color ? [`color:var(--color-${inkKey})`] : []),
    ...(face && !root?.fontFamily && !root?.textStyle ? ["font-family:var(--text-body-font)"] : []),
  ];
}

const ground = (doc: ModeDoc, choice: ModeChoice) => modeTokens(doc, choice).decls.join("");

/** Published pages: the visitor's own dark setting, and modes that a click can choose. */
export function siteModesCss(doc: RuneDocument): string {
  const out: string[] = [];
  for (const group of Object.values(doc.modeGroups ?? {})) {
    if (!group.whenDark) continue;
    const decls = ground(doc, { [group.id]: group.whenDark });
    if (decls) out.push(`@media (prefers-color-scheme:dark){:root{${decls}}}`);
  }
  const chosen = new Map<string, string>();
  for (const node of Object.values(doc.nodes)) {
    for (const a of actionsOf(node)) {
      if (a.do === "mode") chosen.set(`${a.groupId}:${a.modeId}`, a.groupId);
    }
  }
  for (const key of [...chosen.keys()].sort()) {
    const groupId = chosen.get(key) as string;
    const decls = ground(doc, { [groupId]: key.slice(groupId.length + 1) });
    // On the body too, where a page may have chosen a mode of its own.
    if (decls) {
      out.push(`:root[data-modes~="${key}"],:root[data-modes~="${key}"] body{${decls}}`);
    }
  }
  return out.join("\n");
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "mode";

/** The modes for developers: a class for each, and the values that differ. Null without modes. */
export function exportModes(doc: ModeDoc): { css: string; json: string } | null {
  const groups = Object.values(doc.modeGroups ?? {});
  if (groups.length === 0) return null;
  const css: string[] = [];
  const taken = new Set<string>();
  const free = (wanted: string) => {
    let name = wanted;
    for (let i = 2; taken.has(name); i++) name = `${wanted}-${i}`;
    taken.add(name);
    return name;
  };
  const json: Record<string, Record<string, unknown>> = {};
  for (const group of groups) {
    const modes: Record<string, unknown> = {};
    for (const mode of group.modes) {
      const decls = modeTokens(doc, { [group.id]: mode.id }).decls;
      css.push(`.${free(`${slug(group.name)}-${slug(mode.name)}`)}{\n${decls.join("\n")}\n}`);
      modes[mode.name] = mode.values;
    }
    json[group.name] = modes;
  }
  return { css: `${css.join("\n")}\n`, json: `${JSON.stringify(json, null, 2)}\n` };
}
