import { liftCameraPaths } from "./camera-paths.ts";
import { freeElements } from "./free-elements.ts";
import type { Issue } from "./integrity.ts";
import { CURRENT_SCHEMA_VERSION, type RuneDocument } from "./schema/document.ts";
import { validateDocument } from "./validate.ts";

export interface Migration {
  from: number;
  to: number;
  /** Pure: receives a structured clone, returns the next-version document. */
  migrate(doc: Record<string, unknown>): Record<string, unknown>;
}

/** Ordered migrations. Empty while v1 is the only version. Every entry needs a fixture test. */
export const MIGRATIONS: readonly Migration[] = [];

export type LoadFailureReason =
  | "malformed-json"
  | "not-rune"
  | "too-new"
  | "unsupported-version"
  | "migration-failed"
  | "invalid";

export type LoadResult =
  | { ok: true; doc: RuneDocument; migratedFrom: number | null }
  | { ok: false; reason: LoadFailureReason; message: string; issues?: Issue[]; version?: number };

/** Parse → migrate → validate. Never throws for bad input; callers can open recovery mode on failure. */
export function loadDocument(
  input: unknown,
  options: { migrations?: readonly Migration[]; currentVersion?: number } = {},
): LoadResult {
  const migrations = options.migrations ?? MIGRATIONS;
  const currentVersion = options.currentVersion ?? CURRENT_SCHEMA_VERSION;

  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, reason: "not-rune", message: "Not a Rune project" };
  }
  const raw = input as Record<string, unknown>;
  if (raw.format !== "rune")
    return { ok: false, reason: "not-rune", message: "Not a Rune project" };
  const version = raw.schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return { ok: false, reason: "unsupported-version", message: "Missing schema version" };
  }
  if (version > currentVersion) {
    return {
      ok: false,
      reason: "too-new",
      version,
      message: `Made with a newer version of Rune (format v${version}). Update Rune to open it.`,
    };
  }

  let doc: Record<string, unknown> = structuredClone(raw);
  let v = version;
  while (v < currentVersion) {
    const step = migrations.find((m) => m.from === v);
    if (!step || step.to !== v + 1) {
      return {
        ok: false,
        reason: "unsupported-version",
        version,
        message: `No migration from v${v}`,
      };
    }
    try {
      const migrated: unknown = step.migrate(doc);
      if (typeof migrated !== "object" || migrated === null || Array.isArray(migrated)) {
        throw new Error("migration did not return an object");
      }
      doc = migrated as Record<string, unknown>;
    } catch (error) {
      return {
        ok: false,
        reason: "migration-failed",
        version,
        message: `Migration v${v}→v${v + 1} failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    v = step.to;
    doc.schemaVersion = v;
  }

  liftCameraPaths(doc);
  freeElements(doc);
  const result = validateDocument(doc);
  if (!result.ok && result.newer) {
    return {
      ok: false,
      reason: "too-new",
      version,
      message: "Made with a newer version of Rune. Update Rune to open it.",
      issues: result.issues,
    };
  }
  if (!result.ok) {
    return {
      ok: false,
      reason: "invalid",
      message: "The project file is damaged",
      issues: result.issues,
    };
  }
  return { ok: true, doc: result.doc, migratedFrom: version === currentVersion ? null : version };
}

/** Parse JSON text (e.g. `document.json` inside a `.rune` file) and load it. */
export function parseDocumentJson(text: string, maxBytes = 20 * 1024 * 1024): LoadResult {
  if (text.length > maxBytes) {
    return { ok: false, reason: "invalid", message: "The project file is too large" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "malformed-json", message: "The project file is not valid JSON" };
  }
  return loadDocument(parsed);
}
