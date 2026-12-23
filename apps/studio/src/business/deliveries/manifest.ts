/** The manifest is stored as free JSON, so the API types it as any object. Check before reading. */
export interface Manifest {
  delivered_at: string;
  from: string;
  client: string | null;
  files: {
    path: string;
    format: string;
    width: number | null;
    height: number | null;
    bytes: number;
    project: string | null;
    approval_status: string;
    approved_round: number | null;
  }[];
}

export function readManifest(value: unknown): Manifest | null {
  const m = value as Partial<Manifest> | null | undefined;
  if (!m || typeof m.from !== "string" || !Array.isArray(m.files)) return null;
  const whole = m.files.every(
    (f) => f && typeof f.path === "string" && typeof f.format === "string" && f.bytes >= 0,
  );
  return whole ? (m as Manifest) : null;
}
