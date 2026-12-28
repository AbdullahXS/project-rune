/** What can go wrong, in words for the person. */
export const REASONS = {
  missing: "This tool needs a model that is not on this computer yet.",
  damaged: "The model file is not the one Rune expects.",
  memory:
    "This computer has too little free memory for this. Close other programs, or use a smaller picture.",
  blocked: "This version of Rune is not allowed to run models.",
  unsupported: "This computer cannot run this tool.",
  cancelled: "Cancelled.",
  nothing: "Nothing was found.",
  failed: "This did not work.",
} as const;
export type Reason = keyof typeof REASONS;

export class LocalAiError extends Error {
  readonly reason: Reason;
  constructor(reason: Reason, detail?: string) {
    super(detail ?? REASONS[reason]);
    this.name = "LocalAiError";
    this.reason = reason;
  }
}

/** What the runtime throws are strings, numbers from C++ and errors of the browser. */
export function reasonOf(error: unknown): Reason {
  if (error instanceof LocalAiError) return error.reason;
  if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  // A bare number is a C++ exception that left the runtime; here that is always a failed allocation.
  if (/bad_alloc|out of memory|memory access|allocat|Array buffer|^\d+$/i.test(text))
    return "memory";
  // The page's content policy, not the computer.
  if (/Content.Security.Policy|unsafe-eval/i.test(text)) return "blocked";
  if (/WebAssembly|wasm|no available backend/i.test(text)) return "unsupported";
  return "failed";
}
