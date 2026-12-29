import { z } from "zod";
import { COMPONENT_OPS } from "./component-ops.ts";
import { COMPONENT_SET_OPS } from "./component-set-ops.ts";
import { COMPOSITION_OPS } from "./composition-ops.ts";
import type { Actor, OperationDef } from "./core.ts";
import { DOC_OPS } from "./doc-ops.ts";

import { DRAFTING_OPS } from "./drafting-ops.ts";
import { EDITORIAL_OPS } from "./editorial-ops.ts";
import { INTERACTION_OPS } from "./interaction-ops.ts";
import { LANGUAGE_OPS } from "./language-ops.ts";
import { MODE_OPS } from "./mode-ops.ts";
import { NODE_OPS } from "./node-ops.ts";
import { SCENE_OPS } from "./scene-ops.ts";
import { SIZE_OPS } from "./size-ops.ts";
import { VERSION_OPS } from "./version-ops.ts";

/** Every operation the editor, AI, importer and Quality Lab may perform. */
export const OPERATIONS: readonly OperationDef[] = [
  ...NODE_OPS,
  ...DOC_OPS,
  ...COMPONENT_OPS,
  ...COMPONENT_SET_OPS,
  ...MODE_OPS,
  ...INTERACTION_OPS,
  ...COMPOSITION_OPS,
  ...SCENE_OPS,
  ...SIZE_OPS,
  ...VERSION_OPS,
  ...DRAFTING_OPS,
  ...EDITORIAL_OPS,
  ...LANGUAGE_OPS,
];

const BY_TYPE = new Map<string, OperationDef>(OPERATIONS.map((op) => [op.type, op]));
if (BY_TYPE.size !== OPERATIONS.length) throw new Error("Duplicate operation type in registry");

export const getOperation = (type: string): OperationDef | undefined => BY_TYPE.get(type);

export const operationsFor = (actor: Actor) => OPERATIONS.filter((op) => op.actors.includes(actor));

/** Wire format of an operation. `params` are validated against the operation's schema on commit. */
export interface Operation {
  type: string;
  params?: unknown;
}

/** Union schema of every operation (`{ type, params }`) — exported as JSON Schema for the backend/AI. */
export function operationSchema(actor?: Actor) {
  const ops = actor ? operationsFor(actor) : OPERATIONS;
  const variants = ops.map((op) =>
    z
      .strictObject({ type: z.literal(op.type), params: op.params })
      .meta({ description: op.summary }),
  );
  return z.discriminatedUnion("type", variants as [(typeof variants)[number], ...typeof variants]);
}
