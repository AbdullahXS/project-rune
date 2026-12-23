import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { loadDocument, type Migration, parseDocumentJson, validateDocument } from "../src/index.ts";
import { fixture, insert, mustCommit } from "./helpers.ts";

const valid = () => {
  const { doc, rootId } = fixture();
  return mustCommit(doc, [insert(rootId, { type: "section", children: [{ type: "text" }] })]);
};

describe("loadDocument", () => {
  it("loads a valid document (JSON round trip)", () => {
    const doc = valid();
    const r = parseDocumentJson(JSON.stringify(doc));
    expect(r.ok && r.migratedFrom === null).toBe(true);
  });
  it("reports reasons", () => {
    const doc = valid();
    expect(loadDocument(null)).toMatchObject({ reason: "not-rune" });
    expect(loadDocument([])).toMatchObject({ reason: "not-rune" });
    expect(loadDocument({ format: "x" })).toMatchObject({ reason: "not-rune" });
    expect(loadDocument({ ...doc, schemaVersion: "1" })).toMatchObject({
      reason: "unsupported-version",
    });
    expect(loadDocument({ ...doc, schemaVersion: 0 })).toMatchObject({
      reason: "unsupported-version",
    });
    expect(loadDocument({ ...doc, schemaVersion: 1.5 })).toMatchObject({
      reason: "unsupported-version",
    });
    expect(loadDocument({ ...doc, schemaVersion: 2 })).toMatchObject({
      reason: "too-new",
      version: 2,
    });
    expect(loadDocument({ ...doc, schemaVersion: 1e9 })).toMatchObject({ reason: "too-new" });
    expect(loadDocument({ ...doc, schemaVersion: Number.POSITIVE_INFINITY })).toMatchObject({
      reason: "unsupported-version",
    });
    expect(parseDocumentJson("{nope")).toMatchObject({ reason: "malformed-json" });
    expect(parseDocumentJson("x".repeat(100), 10)).toMatchObject({ reason: "invalid" });
    expect(loadDocument({ ...doc, nodes: {} })).toMatchObject({ reason: "invalid" });
    expect(parseDocumentJson(JSON.stringify({ ...doc, schemaVersion: 7 }))).toMatchObject({
      reason: "too-new",
    });
  });
  it("runs migrations in order", () => {
    const doc = valid();
    const order: string[] = [];
    const m1: Migration = {
      from: 1,
      to: 2,
      migrate: (d) => {
        order.push("1->2");
        (d.meta as Record<string, unknown>).name = "migrated";
        return d;
      },
    };
    const m2: Migration = {
      from: 2,
      to: 3,
      migrate: (d) => {
        order.push("2->3");
        expect((d.meta as { name: string }).name).toBe("migrated");
        return d;
      },
    };
    // the schema only accepts v1, so a "v2" doc can only validate if migrations lower nothing: use currentVersion 1 stage below
    const r = loadDocument(
      { ...doc, schemaVersion: 1 },
      { migrations: [m2, m1], currentVersion: 1 },
    );
    expect(r.ok).toBe(true);
    expect(order).toEqual([]);
    // v1 -> v2 where the (v1-only) validator will reject the bumped version: failure is reported, not thrown
    const r2 = loadDocument(doc, { migrations: [m2, m1], currentVersion: 3 });
    expect(order).toEqual(["1->2", "2->3"]);
    expect(r2).toMatchObject({ ok: false, reason: "invalid" });
  });
  it("migration failures and gaps never throw", () => {
    const doc = valid();
    const boom: Migration = {
      from: 1,
      to: 2,
      migrate: () => {
        throw new Error("boom");
      },
    };
    expect(loadDocument(doc, { migrations: [boom], currentVersion: 2 })).toMatchObject({
      reason: "migration-failed",
    });
    expect(loadDocument(doc, { migrations: [], currentVersion: 2 })).toMatchObject({
      reason: "unsupported-version",
    });
    expect(
      loadDocument(doc, { migrations: [{ from: 1, to: 3, migrate: (d) => d }], currentVersion: 3 }),
    ).toMatchObject({ reason: "unsupported-version" });
    const nonObj: Migration = { from: 1, to: 2, migrate: () => null as never };
    expect(() => loadDocument(doc, { migrations: [nonObj], currentVersion: 2 })).not.toThrow();
  });
  it("does not mutate its input", () => {
    const doc = structuredClone(valid()) as unknown as Record<string, unknown>;
    const snap = structuredClone(doc);
    loadDocument(doc, {
      migrations: [
        {
          from: 1,
          to: 2,
          migrate: (d) => {
            d.meta = null;
            return d;
          },
        },
      ],
      currentVersion: 2,
    });
    expect(doc).toEqual(snap);
  });
});

describe("fuzz: loaders never throw", () => {
  it("fc.anything / fc.json", async () => {
    await fc.assert(
      fc.property(fc.anything(), (x) => {
        loadDocument(x);
        validateDocument(x);
      }),
      { numRuns: 500 },
    );
    await fc.assert(
      fc.property(fc.json(), (t) => {
        parseDocumentJson(t);
      }),
      { numRuns: 300 },
    );
    await fc.assert(
      fc.property(fc.string(), (t) => {
        parseDocumentJson(t);
      }),
      { numRuns: 200 },
    );
    await fc.assert(
      fc.property(
        fc.object({
          key: fc.constantFrom("format", "schemaVersion", "nodes", "pages", "__proto__", "dna"),
          values: [fc.anything(), fc.constant("rune"), fc.constant(1)],
        }),
        (o) => {
          loadDocument(o);
        },
      ),
      { numRuns: 300 },
    );
  });
  it("mutated valid docs never throw and are classified", async () => {
    const base = JSON.stringify(valid());
    const paths = (
      v: unknown,
      p: (string | number)[] = [],
      out: (string | number)[][] = [],
    ): (string | number)[][] => {
      out.push(p);
      if (v && typeof v === "object")
        for (const [k, c] of Object.entries(v))
          paths(c, [...p, Array.isArray(v) ? Number(k) : k], out);
      return out;
    };
    const all = paths(JSON.parse(base));
    await fc.assert(
      fc.property(fc.nat(all.length - 1), fc.anything(), fc.boolean(), (i, junk, del) => {
        const doc = JSON.parse(base);
        const path = all[i] as (string | number)[];
        if (path.length > 0) {
          let cur = doc;
          for (const k of path.slice(0, -1)) cur = cur[k];
          const last = path[path.length - 1] as string | number;
          if (del) {
            if (Array.isArray(cur)) cur.splice(last as number, 1);
            else delete cur[last];
          } else cur[last] = junk;
        }
        const r = loadDocument(doc);
        if (r.ok) expect(validateDocument(r.doc).ok).toBe(true);
        else expect(["invalid", "not-rune", "unsupported-version", "too-new"]).toContain(r.reason);
      }),
      { numRuns: 600 },
    );
    // 600 documents are real work; five seconds is too tight on a busy computer.
  }, 30_000);
});

describe("font asset integrity", () => {
  it("rejects a font token pointing at a missing asset", async () => {
    const { createDocument, sequentialIds, validateDocument } = await import("../src/index.ts");
    const doc = createDocument({
      name: "f",
      ids: sequentialIds(),
      now: "2026-01-01T00:00:00.000Z",
    });
    const body = doc.dna.font.body as { assetId?: string; source: string };
    body.source = "asset";
    body.assetId = "a_missing001";
    const result = validateDocument(doc);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.some((i) => i.code === "missing-asset")).toBe(true);
  });
});
