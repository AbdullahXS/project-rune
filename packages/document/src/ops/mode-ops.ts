import { z } from "zod";
import { variedTokens } from "../modes.ts";
import type { RuneDocument } from "../schema/document.ts";
import {
  MODE_VALUE_SCHEMAS,
  ModeGroupIdSchema,
  ModeGroupSchema,
  ModeIdSchema,
  ModeSchema,
} from "../schema/modes.ts";
import {
  NodeIdSchema,
  TOKEN_GROUPS,
  type TokenGroup,
  TokenKeySchema,
} from "../schema/primitives.ts";
import type { TokenPath } from "../tokens.ts";
import {
  ALL_ACTORS,
  asDoc,
  assertEditable,
  assertValidNode,
  type DocDraft,
  defineOp,
  formatZodError,
  getNode,
  OpError,
  plainCopy,
} from "./core.ts";
import { dropFromAll } from "./interaction-ops.ts";

type Values = Record<string, unknown>;

/** Whether a group other than this one already gives the token other values. */
export const variesElsewhere = (
  doc: RuneDocument,
  groupId: string,
  group: TokenGroup,
  key: string,
): boolean =>
  Object.values(doc.modeGroups ?? {}).some(
    (other) =>
      other.id !== groupId && variedTokens(other).some(([g, k]) => g === group && k === key),
  );

/**
 * Before a token goes: its values in modes move to the token that takes its place when that one is
 * the same token under a new name, and go with it otherwise.
 */
export function carryModeValues(draft: DocDraft, from: TokenPath, to: TokenPath | null): void {
  const dna = draft.dna as unknown as Record<TokenGroup, Values>;
  const renamed =
    to !== null &&
    JSON.stringify(dna[from.group][from.key]) === JSON.stringify(dna[to.group][to.key]) &&
    !Object.values(draft.modeGroups ?? {}).some((group) =>
      group.modes.some((m) => Object.hasOwn(m.values[to.group] ?? {}, to.key)),
    );
  for (const group of Object.values(draft.modeGroups ?? {})) {
    for (const mode of group.modes) {
      if (from.group === "font") {
        const fonts = (mode.values.font ?? {}) as Record<string, string>;
        const texts = Object.values(mode.values.text ?? {});
        const used =
          Object.values(fonts).includes(from.key) || texts.some((t) => t.font === from.key);
        if (used && !to) {
          throw new OpError("IN_USE", `Font "${from.key}" is used by the mode "${mode.name}"`);
        }
        if (to) {
          for (const key of Object.keys(fonts)) if (fonts[key] === from.key) fonts[key] = to.key;
          for (const text of texts) if (text.font === from.key) text.font = to.key;
        }
      }
      const values = mode.values[from.group] as Values | undefined;
      if (!values || !Object.hasOwn(values, from.key)) continue;
      if (renamed && to) values[to.key] = plainCopy(values[from.key]);
      delete values[from.key];
      if (Object.keys(values).length === 0) delete mode.values[from.group];
    }
  }
}

const getGroup = (draft: DocDraft, id: string) => {
  const group =
    draft.modeGroups && Object.hasOwn(draft.modeGroups, id) ? draft.modeGroups[id] : undefined;
  if (!group) throw new OpError("NOT_FOUND", `Mode group ${id} does not exist`);
  return group;
};

const getMode = (draft: DocDraft, groupId: string, modeId: string) => {
  const mode = getGroup(draft, groupId).modes.find((m) => m.id === modeId);
  if (!mode) throw new OpError("NOT_FOUND", `Mode ${modeId} does not exist`);
  return mode;
};

/** Takes a choice off every element that made it. */
function unchoose(draft: DocDraft, groupId: string, modeId?: string): void {
  for (const node of Object.values(draft.nodes)) {
    const chosen = node.modes?.[groupId];
    if (!node.modes || !chosen || (modeId && chosen !== modeId)) continue;
    delete node.modes[groupId];
    if (Object.keys(node.modes).length === 0) delete node.modes;
  }
  dropFromAll(
    draft,
    (a) => a.do === "mode" && a.groupId === groupId && (!modeId || a.modeId === modeId),
  );
}

const Name = ModeSchema.shape.name;

export const modeGroupAdd = defineOp({
  type: "modeGroup.add",
  summary:
    "Add a way in which tokens vary, such as Theme with the modes Light and Dark. The first mode is the design system as it is.",
  params: z.strictObject({
    groupId: ModeGroupIdSchema.optional(),
    name: ModeGroupSchema.shape.name,
    modes: z
      .array(z.strictObject({ id: ModeIdSchema.optional(), name: Name }))
      .min(1)
      .max(20),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const id = p.groupId ?? ctx.ids("g");
    draft.modeGroups ??= {};
    if (Object.hasOwn(draft.modeGroups, id)) {
      throw new OpError("CONFLICT", `Mode group ${id} already exists`);
    }
    if (Object.keys(draft.modeGroups).length >= 20) {
      throw new OpError("LIMIT", "A project can have 20 mode groups");
    }
    const modes = p.modes.map((m) => ({ id: m.id ?? ctx.ids("i"), name: m.name, values: {} }));
    if (new Set(modes.map((m) => m.id)).size !== modes.length) {
      throw new OpError("CONFLICT", "Modes need their own ids");
    }
    draft.modeGroups[id] = { id, name: p.name, modes };
  },
});

export const modeGroupUpdate = defineOp({
  type: "modeGroup.update",
  summary:
    "Rename a mode group, or choose the mode that visitors see whose device is set to dark (null for none).",
  params: z.strictObject({
    groupId: ModeGroupIdSchema,
    name: ModeGroupSchema.shape.name.optional(),
    whenDark: ModeIdSchema.nullable().optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const group = getGroup(draft, p.groupId);
    if (p.name !== undefined) group.name = p.name;
    if (p.whenDark === null) delete group.whenDark;
    else if (p.whenDark !== undefined) {
      group.whenDark = getMode(draft, group.id, p.whenDark).id;
    }
  },
});

export const modeGroupRemove = defineOp({
  type: "modeGroup.remove",
  summary: "Remove a mode group. Everything goes back to the design system's own values.",
  params: z.strictObject({ groupId: ModeGroupIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const group = getGroup(draft, p.groupId);
    unchoose(draft, group.id);
    delete draft.modeGroups?.[group.id];
    if (draft.modeGroups && Object.keys(draft.modeGroups).length === 0) delete draft.modeGroups;
  },
});

export const modeAdd = defineOp({
  type: "mode.add",
  summary: "Add a mode to a group, optionally starting from the values of another one.",
  params: z.strictObject({
    groupId: ModeGroupIdSchema,
    modeId: ModeIdSchema.optional(),
    name: Name,
    copyFrom: ModeIdSchema.optional(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const group = getGroup(draft, p.groupId);
    const id = p.modeId ?? ctx.ids("i");
    if (group.modes.some((m) => m.id === id)) throw new OpError("CONFLICT", `Mode ${id} exists`);
    if (group.modes.length >= 20) throw new OpError("LIMIT", "A group can have 20 modes");
    const values = p.copyFrom ? plainCopy(getMode(draft, group.id, p.copyFrom).values) : {};
    group.modes.push({ id, name: p.name, values });
  },
});

export const modeRename = defineOp({
  type: "mode.rename",
  summary: "Rename a mode.",
  params: z.strictObject({ groupId: ModeGroupIdSchema, modeId: ModeIdSchema, name: Name }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    getMode(draft, p.groupId, p.modeId).name = p.name;
  },
});

export const modeRemove = defineOp({
  type: "mode.remove",
  summary: "Remove a mode. What used it goes back to the first one, which cannot be removed.",
  params: z.strictObject({ groupId: ModeGroupIdSchema, modeId: ModeIdSchema }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const group = getGroup(draft, p.groupId);
    const mode = getMode(draft, p.groupId, p.modeId);
    const at = group.modes.findIndex((m) => m.id === mode.id);
    if (at === 0) throw new OpError("INVALID_TARGET", "The first mode is the design system itself");
    unchoose(draft, group.id, mode.id);
    group.modes.splice(at, 1);
    if (group.whenDark === p.modeId) delete group.whenDark;
  },
});

export const modeSetValue = defineOp({
  type: "mode.setValue",
  summary:
    "Give a token another value in a mode (a colour as hex, a font as the name of another font token); null returns to the design system's value.",
  params: z.strictObject({
    groupId: ModeGroupIdSchema,
    modeId: ModeIdSchema,
    group: z.enum(TOKEN_GROUPS),
    key: TokenKeySchema,
    value: z.unknown(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p) {
    const modes = getGroup(draft, p.groupId);
    const mode = getMode(draft, p.groupId, p.modeId);
    if (modes.modes[0]?.id === mode.id) {
      throw new OpError(
        "INVALID_TARGET",
        "The first mode shows the design system: change the token",
      );
    }
    if (!Object.hasOwn(draft.dna[p.group], p.key)) {
      throw new OpError("NOT_FOUND", `Token "${p.group}.${p.key}" does not exist`);
    }
    if (p.value === null || p.value === undefined) {
      const values = mode.values[p.group] as Values | undefined;
      if (!values) return;
      delete values[p.key];
      if (Object.keys(values).length === 0) delete mode.values[p.group];
      return;
    }
    const parsed = MODE_VALUE_SCHEMAS[p.group].safeParse(p.value);
    if (!parsed.success) throw new OpError("INVALID_PARAMS", formatZodError(parsed.error));
    if (variesElsewhere(asDoc(draft), p.groupId, p.group, p.key)) {
      throw new OpError("CONFLICT", `"${p.key}" already varies in another group`);
    }
    const font =
      p.group === "font"
        ? (parsed.data as string)
        : p.group === "text"
          ? (parsed.data as { font: string }).font
          : null;
    if (font !== null && !Object.hasOwn(draft.dna.font, font)) {
      throw new OpError("NOT_FOUND", `Font "${font}" does not exist`);
    }
    mode.values[p.group] ??= {};
    (mode.values[p.group] as Values)[p.key] = structuredClone(parsed.data);
  },
});

export const nodeSetMode = defineOp({
  type: "node.setMode",
  summary:
    "Choose the mode of a group for an element and everything in it (a page's root for the page); null follows what is around it.",
  params: z.strictObject({
    nodeId: NodeIdSchema,
    groupId: ModeGroupIdSchema,
    modeId: ModeIdSchema.nullable(),
  }),
  actors: ALL_ACTORS,
  apply(draft, p, ctx) {
    const node = getNode(draft, p.nodeId);
    assertEditable(draft, node.id, ctx);
    if (p.modeId === null) {
      delete node.modes?.[p.groupId];
      if (node.modes && Object.keys(node.modes).length === 0) delete node.modes;
      return;
    }
    getMode(draft, p.groupId, p.modeId);
    node.modes = { ...plainCopy(node.modes ?? {}), [p.groupId]: p.modeId };
    assertValidNode(draft, node);
  },
});

export const MODE_OPS = [
  modeGroupAdd,
  modeGroupUpdate,
  modeGroupRemove,
  modeAdd,
  modeRename,
  modeRemove,
  modeSetValue,
  nodeSetMode,
] as const;
