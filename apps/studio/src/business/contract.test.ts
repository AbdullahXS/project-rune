/** Every value a filter, sort or choice can send is one the API accepts. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { STATUS as DELIVERY_STATUS } from "./deliveries/Deliveries.tsx";
import { readManifest } from "./deliveries/manifest.ts";
import { KINDS } from "./library/Library.tsx";
import { KIND_OPTIONS } from "./orgs/CreateOrg.tsx";
import { LEVEL_LABEL, ROLES } from "./permissions.ts";
import { PROJECT_KINDS } from "./production/JobPage.tsx";
import { SORTS } from "./production/Jobs.tsx";
import { REQUEST_STATUS } from "./production/Requests.tsx";
import { PRIORITY_LABEL, REVIEW_STATUS, STATUS_LABEL } from "./work.ts";

const spec = JSON.parse(readFileSync(resolve(process.cwd(), "../../backend/openapi.json"), "utf8"));

/** Every enum value anywhere inside a schema. */
function values(schema: unknown): string[] {
  if (!schema || typeof schema !== "object") return [];
  const s = schema as Record<string, unknown>;
  if (typeof s.$ref === "string") {
    return values(spec.components.schemas[s.$ref.split("/").pop() as string]);
  }
  const own = Array.isArray(s.enum) ? (s.enum as string[]) : [];
  return [...own, ...[s.items, ...((s.anyOf as unknown[]) ?? [])].flatMap(values)];
}
const query = (path: string, name: string) =>
  values(
    spec.paths[path].get.parameters.find((p: { name: string }) => p.name === name)?.schema,
  ).sort();
const field = (schema: string, name: string) =>
  values(spec.components.schemas[schema].properties[name]).sort();

const ORG = "/orgs/{org_id}";
const sorted = (list: readonly string[]) => [...list].sort();

describe("list filters and sorts", () => {
  it("match the job list", () => {
    const accepted = query(`${ORG}/jobs`, "sort");
    for (const sort of [...SORTS.map((s) => s.value), "board"]) expect(accepted).toContain(sort);
    expect(sorted(Object.keys(STATUS_LABEL))).toEqual(query(`${ORG}/jobs`, "status"));
    expect(sorted(Object.keys(PRIORITY_LABEL))).toEqual(query(`${ORG}/jobs`, "priority"));
  });
  it("match requests, reviews, deliveries and the library", () => {
    expect(sorted(Object.keys(REQUEST_STATUS))).toEqual(query(`${ORG}/requests`, "status"));
    expect(sorted(Object.keys(REVIEW_STATUS))).toEqual(query(`${ORG}/reviews`, "status"));
    // The filter is typed as any string; the values are those of the summary it returns.
    expect(sorted(Object.keys(DELIVERY_STATUS))).toEqual(field("DeliveryDetail", "status"));
    const kinds = query(`${ORG}/resources`, "kind");
    for (const k of KINDS) if (k.value) expect(kinds).toContain(k.value);
  });
});

describe("choices sent to the API", () => {
  it("match their enums", () => {
    expect(sorted(KIND_OPTIONS.map((k) => k.value))).toEqual(field("OrgCreate", "kind"));
    expect(sorted(PROJECT_KINDS.map((k) => k.value))).toEqual(field("JobProjectIn", "kind"));
    expect(sorted(ROLES)).toEqual(field("MemberOut", "role"));
    for (const level of Object.keys(LEVEL_LABEL)) {
      expect(field("InvitationCreate", "workspace_level")).toContain(level);
    }
  });
});

describe("a stored manifest", () => {
  it("is read only when it has the shape the screen shows", () => {
    const file = { path: "a/b.png", format: "png", bytes: 3 };
    expect(readManifest({ from: "Northwind", files: [file] })?.files).toHaveLength(1);
    expect(readManifest({ from: "Northwind", files: [{ path: 1 }] })).toBeNull();
    expect(readManifest({ files: [] })).toBeNull();
    expect(readManifest(null)).toBeNull();
  });
});
