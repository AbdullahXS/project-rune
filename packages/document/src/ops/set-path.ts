import { z } from "zod";
import { OpError } from "./core.ts";

/** Dot-separated. Entries of lists are addressed by their id. */
export const PropertyPathSchema = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]{1,40}){0,6}$/);

/** Writes into a plain copy; the caller checks the result. Without a value, the entry goes. */
export function setAtPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let at: unknown = target;
  for (const [i, part] of parts.entries()) {
    const last = i === parts.length - 1;
    if (Array.isArray(at)) {
      const list: unknown[] = at;
      const index = list.findIndex((x) => (x as { id?: string } | null)?.id === part);
      if (index < 0) throw new OpError("NOT_FOUND", `Nothing at "${path}"`);
      if (!last) at = list[index];
      else if (value === undefined) list.splice(index, 1);
      else list[index] = value;
    } else if (typeof at === "object" && at !== null) {
      if (["__proto__", "constructor", "prototype"].includes(part)) {
        throw new OpError("INVALID_TARGET", `Nothing at "${path}"`);
      }
      const record = at as Record<string, unknown>;
      if (!last) at = Object.hasOwn(record, part) ? record[part] : undefined;
      else if (value === undefined) delete record[part];
      else record[part] = value;
    } else throw new OpError("NOT_FOUND", `Nothing at "${path}"`);
  }
}
