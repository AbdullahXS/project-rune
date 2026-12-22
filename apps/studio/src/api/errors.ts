/** Normalised outcome of an API call. Network failures and HTTP failures are both values, never throws. */
export type ApiErrorKind =
  | "network"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation"
  | "rate_limited"
  | "too_large"
  | "server"
  | "http";

export interface FieldIssue {
  field: string;
  message: string;
}

export interface ApiError {
  kind: ApiErrorKind;
  status: number;
  /** Backend error code (e.g. `invalid_credentials`, `revision_conflict`), or "network". */
  code: string;
  message: string;
  details?: unknown;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

function kindFor(status: number): ApiErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 413) return "too_large";
  if (status === 422) return "validation";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  return "http";
}

/** Parses the backend envelope `{"error": {"code", "message", "details"}}`; tolerant of anything else. */
export function toApiError(status: number, body: unknown): ApiError {
  const envelope =
    body && typeof body === "object" && "error" in body
      ? (body as { error: unknown }).error
      : undefined;
  const e = envelope && typeof envelope === "object" ? (envelope as Record<string, unknown>) : {};
  return {
    kind: kindFor(status),
    status,
    code: typeof e.code === "string" ? e.code : "http_error",
    message: typeof e.message === "string" ? e.message : `Request failed (${status})`,
    details: e.details,
  };
}

export function networkError(cause: unknown): ApiError {
  return {
    kind: "network",
    status: 0,
    code: "network",
    message: cause instanceof Error ? cause.message : "Network request failed",
  };
}

/** `details` of a 422 is `[{loc: ["body", "password"], msg, type}]`. */
export function fieldIssues(error: ApiError): FieldIssue[] {
  if (!Array.isArray(error.details)) return [];
  const issues: FieldIssue[] = [];
  for (const d of error.details) {
    if (!d || typeof d !== "object") continue;
    const { loc, msg } = d as { loc?: unknown; msg?: unknown };
    if (!Array.isArray(loc) || typeof msg !== "string") continue;
    issues.push({ field: String(loc.at(-1) ?? ""), message: msg });
  }
  return issues;
}

/** `{current_revision, base_revision}` as raised by the backend on a stale PUT /document. */
export function conflictRevision(error: ApiError): number | undefined {
  const d = error.details;
  if (d && typeof d === "object" && "current_revision" in d) {
    const n = (d as { current_revision: unknown }).current_revision;
    return typeof n === "number" ? n : undefined;
  }
  return undefined;
}
