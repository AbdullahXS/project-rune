import { enablePatches, type Patch, produceWithPatches } from "immer";
import { createId, type IdFactory } from "./ids.ts";
import { type Actor, formatZodError, OpError, type OpErrorCode } from "./ops/core.ts";
import { getOperation, type Operation } from "./ops/registry.ts";
import { brokenRule, type LineCounter } from "./rules.ts";
import type { RuneDocument } from "./schema/document.ts";
import { followSizes } from "./sizes.ts";

enablePatches();

export interface CommitOptions {
  actor: Actor;
  ids?: IdFactory;
  /** Defaults: 500 ops for AI change sets, 10 000 otherwise. */
  maxOps?: number;
  /** How many lines a text takes, for rules on lines. Without it only its own breaks count. */
  countLines?: LineCounter;
}

export interface CommitFailure {
  code: OpErrorCode;
  message: string;
  opIndex: number;
  opType: string;
  path?: string;
}

export type CommitResult =
  | {
      ok: true;
      doc: RuneDocument;
      patches: Patch[];
      inversePatches: Patch[];
      ops: Operation[];
    }
  | { ok: false; error: CommitFailure };

/**
 * Apply operations atomically. Every op is validated against the document as modified by the
 * previous ops; the first failure aborts the whole transaction and the input document is returned
 * untouched (`ok: false`). Unexpected exceptions (bugs) are rethrown, never swallowed.
 */
export function commit(
  doc: RuneDocument,
  ops: readonly Operation[],
  options: CommitOptions,
): CommitResult {
  const limit = options.maxOps ?? (options.actor === "ai" ? 500 : 10_000);
  const fail = (code: OpErrorCode, message: string, opIndex: number, opType: string) =>
    ({ ok: false, error: { code, message, opIndex, opType } }) as const;

  if (!Array.isArray(ops)) return fail("INVALID_PARAMS", "Operations must be an array", -1, "");
  if (ops.length > limit) return fail("LIMIT", `At most ${limit} operations per commit`, -1, "");
  if (ops.length === 0) return { ok: true, doc, patches: [], inversePatches: [], ops: [] };

  const ctx = { actor: options.actor, ids: options.ids ?? createId };
  let index = -1;
  let opType = "";
  try {
    const [next, patches, inversePatches] = produceWithPatches(doc, (draft) => {
      for (const op of ops) {
        index++;
        opType = typeof op?.type === "string" ? op.type : "";
        const def = getOperation(opType);
        if (!def) throw new OpError("UNKNOWN_OP", `Unknown operation "${opType}"`);
        if (!def.actors.includes(ctx.actor)) {
          throw new OpError("FORBIDDEN", `${ctx.actor} may not perform ${opType}`);
        }
        const parsed = def.params.safeParse(op.params ?? {});
        if (!parsed.success) throw new OpError("INVALID_PARAMS", formatZodError(parsed.error));
        def.apply(draft, parsed.data, ctx);
      }
      followSizes(doc, draft, ctx);
    });
    const refusal = brokenRule(doc, next, options.actor, options.countLines);
    if (refusal) {
      return {
        ok: false,
        error: {
          code: "RULE",
          message: refusal.message,
          opIndex: ops.length - 1,
          opType,
          path: `nodes.${refusal.nodeId}`,
        },
      };
    }
    return { ok: true, doc: next, patches, inversePatches, ops: [...ops] };
  } catch (error) {
    if (error instanceof OpError) {
      return {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          opIndex: index,
          opType,
          ...(error.path !== undefined && { path: error.path }),
        },
      };
    }
    throw error;
  }
}
