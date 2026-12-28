import type { Issue } from "./integrity.ts";
import type { ColorTokenSchema, VisualDNA } from "./schema/dna.ts";
import type { RuneDocument } from "./schema/document.ts";
import type { ModeChoice, ModeGroup, ModeValues } from "./schema/modes.ts";
import type { RuneNode } from "./schema/nodes.ts";
import { TOKEN_GROUPS, type TokenGroup } from "./schema/primitives.ts";

type Values = Record<string, unknown>;

const own = (values: ModeValues, group: TokenGroup): Values => (values[group] ?? {}) as Values;

/** The tokens that a mode group gives other values, as `[group, key]`. */
export function variedTokens(group: ModeGroup): [TokenGroup, string][] {
  const seen = new Set<string>();
  const out: [TokenGroup, string][] = [];
  for (const mode of group.modes) {
    for (const name of TOKEN_GROUPS) {
      for (const key of Object.keys(own(mode.values, name))) {
        if (seen.has(`${name}.${key}`)) continue;
        seen.add(`${name}.${key}`);
        out.push([name, key]);
      }
    }
  }
  return out;
}

/** The design system as it is in the chosen modes. The same object when nothing is chosen. */
export function dnaInModes(
  doc: Pick<RuneDocument, "dna" | "modeGroups">,
  choice: ModeChoice | undefined,
): VisualDNA {
  const groups = Object.entries(choice ?? {}).flatMap(([groupId, modeId]) => {
    const group = doc.modeGroups?.[groupId];
    const mode = group?.modes.find((m) => m.id === modeId);
    return group && mode ? [mode.values] : [];
  });
  if (groups.length === 0) return doc.dna;
  const out = { ...doc.dna };
  for (const values of groups) {
    for (const name of TOKEN_GROUPS) {
      const changed = own(values, name);
      if (Object.keys(changed).length === 0) continue;
      const next: Values = { ...(out[name] as Values) };
      for (const [key, value] of Object.entries(changed)) {
        if (!Object.hasOwn(next, key)) continue;
        if (name === "color") {
          next[key] = { ...(next[key] as (typeof ColorTokenSchema)["_output"]), value };
        } else if (name === "font") next[key] = doc.dna.font[value as string] ?? next[key];
        else next[key] = value;
      }
      (out as Values)[name] = next;
    }
  }
  return out;
}

/** The modes in force at a node, given it and its ancestors, nearest first. */
export function modesAt(chain: readonly Pick<RuneNode, "modes">[]): ModeChoice | undefined {
  let out: ModeChoice | undefined;
  for (const { modes } of chain) if (modes) out = { ...modes, ...out };
  return out;
}

/** The design system in force at a node of the document. */
export function dnaAt(doc: RuneDocument, nodeId: string): VisualDNA {
  if (!doc.modeGroups) return doc.dna;
  const chain: RuneNode[] = [];
  let node = doc.nodes[nodeId];
  while (node && chain.length < 10_000) {
    chain.push(node);
    node = node.parentId ? doc.nodes[node.parentId] : undefined;
  }
  return dnaInModes(doc, modesAt(chain));
}

export function nodeModeIssues(doc: RuneDocument, node: RuneNode): Issue[] {
  return Object.entries(node.modes ?? {}).flatMap(([groupId, modeId]) => {
    const group =
      doc.modeGroups && Object.hasOwn(doc.modeGroups, groupId)
        ? doc.modeGroups[groupId]
        : undefined;
    if (group?.modes.some((m) => m.id === modeId)) return [];
    return [
      {
        code: "missing-mode",
        message: `Mode ${modeId} does not exist`,
        path: `nodes.${node.id}.modes`,
      },
    ];
  });
}

export function modeIssues(doc: RuneDocument): Issue[] {
  const out: Issue[] = [];
  const claimed = new Map<string, string>();
  for (const [key, group] of Object.entries(doc.modeGroups ?? {})) {
    const add = (code: string, message: string) =>
      out.push({ code, message, path: `modeGroups.${key}` });
    if (group.id !== key) add("id-mismatch", `Mode group key ${key} ≠ id ${group.id}`);
    const ids = new Set(group.modes.map((m) => m.id));
    if (ids.size !== group.modes.length) add("id-mismatch", "Modes need their own ids");
    if (group.whenDark && !ids.has(group.whenDark)) {
      add("missing-mode", `Mode ${group.whenDark} does not exist`);
    }
    if (Object.values(group.modes[0]?.values ?? {}).some((v) => v && Object.keys(v).length > 0)) {
      add("mode-base", "The first mode is the design system and has no values of its own");
    }
    for (const [name, token] of variedTokens(group)) {
      const path = `${name}.${token}`;
      if (!Object.hasOwn(doc.dna[name], token)) {
        add("unresolved-token", `Token "${path}" does not exist`);
      }
      const other = claimed.get(path);
      if (other) add("mode-overlap", `"${path}" already varies in "${other}"`);
      claimed.set(path, group.name);
    }
    for (const mode of group.modes) {
      const fonts = [
        ...Object.values(mode.values.font ?? {}),
        ...Object.values(mode.values.text ?? {}).map((t) => t.font),
      ];
      for (const font of fonts) {
        if (!Object.hasOwn(doc.dna.font, font)) {
          add("unresolved-token", `Font "${font}" does not exist`);
        }
      }
    }
  }
  return out;
}
