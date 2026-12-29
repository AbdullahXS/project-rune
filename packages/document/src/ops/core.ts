import { current, type Draft, isDraft } from "immer";
import type { z } from "zod";
import type { IdFactory } from "../ids.ts";
import { instanceIssues, nodeReferenceIssues } from "../integrity.ts";
import { placeProblem } from "../placement.ts";
import type { RuneDocument } from "../schema/document.ts";
import { NodeSchema, type NodeType, type RuneNode } from "../schema/nodes.ts";

export const ACTORS = ["user", "ai", "system"] as const;
export type Actor = (typeof ACTORS)[number];

export type OpErrorCode =
  | "UNKNOWN_OP"
  | "INVALID_PARAMS"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "LOCKED"
  | "INVALID_TARGET"
  | "INVALID_RESULT"
  | "CONFLICT"
  | "IN_USE"
  | "LIMIT"
  | "RULE";

/** Expected, user-facing failure of an operation. Anything else thrown during apply is a bug. */
export class OpError extends Error {
  readonly code: OpErrorCode;
  readonly path: string | undefined;
  constructor(code: OpErrorCode, message: string, path?: string) {
    super(message);
    this.name = "OpError";
    this.code = code;
    this.path = path;
  }
}

export interface OpContext {
  actor: Actor;
  ids: IdFactory;
}

export type DocDraft = Draft<RuneDocument>;

export interface OperationDef<S extends z.ZodType = z.ZodType> {
  type: string;
  /** One line, shown to the AI as the tool description and in history labels. */
  summary: string;
  params: S;
  actors: readonly Actor[];
  apply(draft: DocDraft, params: z.output<S>, ctx: OpContext): void;
}

export const defineOp = <S extends z.ZodType>(def: OperationDef<S>): OperationDef<S> => def;

export const ALL_ACTORS: readonly Actor[] = ACTORS;

// ── helpers shared by operations ─────────────────────────────────────────────

/** Deep, mutable, non-draft copy (safe to insert elsewhere in the draft). */
export const plainCopy = <T>(value: T): T =>
  structuredClone(isDraft(value) ? current(value as object) : value) as T;

/** Read the draft as a document for read-only helpers (integrity checks, token walks). */
export const asDoc = (draft: DocDraft) => draft as unknown as RuneDocument;

export function getNode(draft: DocDraft, id: string): Draft<RuneNode> {
  const node = Object.hasOwn(draft.nodes, id) ? draft.nodes[id] : undefined;
  if (!node) throw new OpError("NOT_FOUND", `Node ${id} does not exist`, `nodes.${id}`);
  return node;
}

export function subtreeIds(draft: DocDraft, id: string): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length > 0) {
    const next = stack.pop() as string;
    out.push(next);
    const node = getNode(draft, next);
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i] as string);
  }
  return out;
}

/** AI may not touch a locked node, anything inside a locked node, or (for subtree ops) anything containing one. */
export function assertEditable(
  draft: DocDraft,
  id: string,
  ctx: OpContext,
  scope: "node" | "subtree" = "node",
): void {
  if (ctx.actor !== "ai") return;
  let cursor: Draft<RuneNode> | undefined = getNode(draft, id);
  let guard = 0;
  while (cursor) {
    if (cursor.locked) throw new OpError("LOCKED", `Node ${cursor.id} is locked`, `nodes.${id}`);
    if (++guard > 10000) throw new OpError("INVALID_TARGET", "Ancestor chain too deep");
    cursor = cursor.parentId ? getNode(draft, cursor.parentId) : undefined;
  }
  if (scope === "subtree") {
    for (const sub of subtreeIds(draft, id)) {
      if (getNode(draft, sub).locked) {
        throw new OpError("LOCKED", `Node ${sub} inside ${id} is locked`, `nodes.${sub}`);
      }
    }
  }
}

/** Linked boxes share their words and look: the AI may not change one while another is locked. */
export function assertFlowsEditable(draft: DocDraft, ids: Iterable<string>, ctx: OpContext): void {
  if (ctx.actor !== "ai" || !draft.flows) return;
  const touched = new Set(ids);
  for (const { boxes } of Object.values(draft.flows)) {
    if (boxes.some((id) => touched.has(id))) for (const id of boxes) assertEditable(draft, id, ctx);
  }
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((i) => `${i.path.length ? i.path.join(".") : "(root)"}: ${i.message}`)
    .join("; ");
}

/** Refuse a container that cannot take an element. `more`: 0 when it holds the element already. */
export function assertPlace(
  draft: DocDraft,
  parentId: string,
  node: { type: NodeType; fills?: string | undefined },
  more = 1,
): void {
  const problem = placeProblem(asDoc(draft), parentId, [node], more);
  if (problem) throw new OpError("INVALID_TARGET", problem, `nodes.${parentId}`);
}

/** Check every instance among `ids` once they sit at their final place in the tree. */
export function assertInstancesFit(draft: DocDraft, ids: Iterable<string>): void {
  for (const id of ids) {
    const node = getNode(draft, id);
    if (node.type !== "instance") continue;
    const issue = instanceIssues(asDoc(draft), node as RuneNode)[0];
    if (issue) throw new OpError("INVALID_TARGET", issue.message, issue.path);
  }
}

/** Re-validate a node after mutation: schema + token/asset references. */
export function assertValidNode(draft: DocDraft, node: Draft<RuneNode> | RuneNode): void {
  const plain = isDraft(node) ? current(node) : node;
  const parsed = NodeSchema.safeParse(plain);
  if (!parsed.success) {
    throw new OpError("INVALID_RESULT", formatZodError(parsed.error), `nodes.${plain.id}`);
  }
  const issues = nodeReferenceIssues(asDoc(draft), plain as RuneNode);
  const first = issues[0];
  if (first) throw new OpError("INVALID_RESULT", first.message, first.path);
}
