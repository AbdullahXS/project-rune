/**
 * Who may change the rules on objects. A project of an organisation can keep that to certain roles;
 * the server compares every save with the stored project and refuses the same things.
 */
import type { DocumentSettings, RuneDocument } from "./schema/document.ts";
import type { RuneNode } from "./schema/nodes.ts";

export const ROLES = ["guest", "viewer", "creator", "manager", "admin", "owner"] as const;
/** The role of a person in the organisation that a project belongs to. */
export type Role = (typeof ROLES)[number];
type Keeper = NonNullable<DocumentSettings["rulesBy"]>;

const WHO: Record<Keeper, string> = {
  creator: "Only members of the organisation",
  manager: "Only managers and above",
  admin: "Only admins and owners",
  owner: "Only owners",
};
export const keptBy = (role: Keeper): string => `${WHO[role]} can change rules here.`;

const reaches = (role: Role, least: Role) => ROLES.indexOf(role) >= ROLES.indexOf(least);

/** Whether someone may change rules. Without a role the project is their own. */
export function mayChangeRules(doc: RuneDocument, role: Role | undefined): boolean {
  const least = doc.settings.rulesBy;
  return !least || !role || reaches(role, least);
}

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(Reflect.get(a, k), Reflect.get(b, k)))
  );
};

/** Why a change from `before` to `after` is refused for this role, or null when it is fine. */
export function rulesTaken(
  before: RuneDocument,
  after: RuneDocument,
  role: Role | undefined,
): { message: string; nodeId?: string } | null {
  if (!role || before === after) return null;
  const least = before.settings.rulesBy;
  const next = after.settings.rulesBy;
  // Nobody hands the rules to a role above their own: they could not take that back.
  if (next && next !== least && !reaches(role, next)) return { message: keptBy(next) };
  if (!least || reaches(role, least)) return null;
  if (next !== least) return { message: keptBy(least) };
  if (before.nodes === after.nodes) return null;
  const lost = Object.values(before.nodes).find((n: RuneNode) => {
    const now = Object.hasOwn(after.nodes, n.id) ? after.nodes[n.id] : undefined;
    return n.rules && now !== n && !same(n.rules, now?.rules);
  });
  return lost ? { message: keptBy(least), nodeId: lost.id } : null;
}
