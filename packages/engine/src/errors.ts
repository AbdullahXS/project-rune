/** What went wrong, what the person can do about it, and a log that is safe to hand to someone. */

export type ErrorCode =
  | "storage-full"
  | "storage-unavailable"
  | "damaged-project"
  | "missing-asset"
  | "outdated-app"
  | "offline"
  | "unsupported"
  | "no-graphics"
  | "out-of-memory"
  | "unknown";

export type RecoveryAction = "retry" | "reload" | "free-space" | "download" | "restore";

export interface Problem {
  code: ErrorCode;
  /** For people: what happened, in one sentence. */
  message: string;
  /** Most useful first. */
  actions: readonly RecoveryAction[];
  /** Trying the same thing again may work without anyone doing anything. */
  transient: boolean;
}

const PROBLEMS: Record<ErrorCode, Omit<Problem, "code">> = {
  "storage-full": {
    message: "There is no space left to save.",
    actions: ["free-space", "download", "retry"],
    transient: false,
  },
  "storage-unavailable": {
    message: "Storage on this device can't be reached.",
    actions: ["retry", "reload", "download"],
    transient: true,
  },
  "damaged-project": {
    message: "This project's data is damaged. Nothing was changed.",
    actions: ["restore", "download"],
    transient: false,
  },
  "missing-asset": {
    message: "A picture or font in this project is missing.",
    actions: ["retry"],
    transient: false,
  },
  "outdated-app": {
    message: "Rune was updated. Reload to continue.",
    actions: ["reload"],
    transient: false,
  },
  offline: { message: "No connection.", actions: ["retry"], transient: true },
  unsupported: { message: "This isn't supported here.", actions: [], transient: false },
  "no-graphics": {
    message: "This browser can't draw films and 3D. Turn on hardware acceleration or try another.",
    actions: ["reload"],
    transient: false,
  },
  "out-of-memory": {
    message: "There isn't enough memory for this.",
    actions: ["reload"],
    transient: false,
  },
  unknown: { message: "Something went wrong.", actions: ["retry", "reload"], transient: false },
};

export const problem = (code: ErrorCode): Problem => ({ code, ...PROBLEMS[code] });

interface ErrorLike {
  name: string;
  message: string;
  stack: string;
}

function read(error: unknown): ErrorLike {
  const e = (typeof error === "object" && error !== null ? error : { message: error }) as Partial<
    Record<keyof ErrorLike, unknown>
  >;
  return {
    name: typeof e.name === "string" ? e.name : "Error",
    message: typeof e.message === "string" ? e.message : String(e.message ?? ""),
    stack: typeof e.stack === "string" ? e.stack : "",
  };
}

/** By error name first; messages differ between browsers and are only a fallback. */
export function classify(error: unknown): Problem {
  const { name, message } = read(error);
  if (
    name === "QuotaExceededError" ||
    /quota.*exceeded|no space left|not enough free space/i.test(message)
  ) {
    return problem("storage-full");
  }
  // A lazy chunk of an older version that the server no longer has.
  if (
    /dynamically imported module|importing a module script failed|unable to preload/i.test(message)
  ) {
    return problem("outdated-app");
  }
  if (
    /^(InvalidStateError|TransactionInactiveError|UnknownError|AbortError)$/.test(name) &&
    /database|transaction|storage|indexed/i.test(message)
  ) {
    return problem("storage-unavailable");
  }
  if (/^(NotSupportedError|SecurityError)$/.test(name)) return problem("unsupported");
  if (/webgl context/i.test(message)) return problem("no-graphics");
  if (/out of memory|array buffer allocation failed|invalid array length/i.test(message)) {
    return problem("out-of-memory");
  }
  if (/failed to fetch|networkerror|load failed/i.test(message)) return problem("offline");
  return problem("unknown");
}

/** Reports from the browser that nothing failed and nobody can act on. */
export function isNoise(error: unknown): boolean {
  const { name, message } = read(error);
  return (
    name === "AbortError" || /^ResizeObserver loop/.test(message) || message === "Script error."
  );
}

const REDACTIONS: readonly (readonly [RegExp, string])[] = [
  [/\b(?:data|blob):[^\s"')]+/gi, "[data]"],
  // Quoted text is often a name or a piece of the design.
  [/(["“'`])(?:(?!\1).){3,}?["”'`]/g, "[text]"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
  [/\b(?:Bearer|Basic)\s+\S+/gi, "[token]"],
  // Addresses keep only the file name, which is all a stack trace needs.
  [/\b(?:https?|file|tauri|asset):\/\/[^\s)]*?([\w.-]+\.(?:m?[jt]sx?|css))(?:\?[^\s:)]*)?/gi, "$1"],
  [/\b(?:https?|file|tauri|asset):\/\/[^\s)]+/gi, "[address]"],
  [/(?:[A-Za-z]:\\|\\\\|\/(?:Users|home)\/)[^\n:*?"<>|)]*/g, "[path]"],
  [/\b[A-Za-z0-9_-]{24,}\b/g, "[id]"],
];

/** Removes names, addresses, tokens, paths and design text. Applied before anything is stored. */
export function redact(text: string, limit = 300): string {
  let out = text.slice(0, limit * 8);
  for (const [pattern, with_] of REDACTIONS) out = out.replace(pattern, with_);
  return out.length > limit ? `${out.slice(0, limit)}…` : out;
}

export interface LogEntry {
  /** ISO time of the last occurrence. */
  at: string;
  /** Which part reported it, e.g. "autosave" or "inspector". */
  source: string;
  code: ErrorCode;
  name: string;
  detail: string;
  stack: string[];
  count: number;
}

export interface LogStorage {
  read(): string | null;
  write(text: string): void;
}

export interface ErrorLog {
  /** Returns the classified problem; noise is classified too but not kept. */
  report(error: unknown, source: string): Problem;
  entries(): readonly LogEntry[];
  clear(): void;
  subscribe(listener: () => void): () => void;
}

/** Newest first. Repeats raise a count, so a loop of errors can't fill the log or the disk. */
export function createErrorLog({
  storage,
  max = 100,
  now = () => new Date(),
}: {
  storage?: LogStorage | undefined;
  max?: number;
  now?: () => Date;
} = {}): ErrorLog {
  let entries: readonly LogEntry[] = load(storage, max);
  const listeners = new Set<() => void>();
  const set = (next: readonly LogEntry[]) => {
    entries = next;
    try {
      storage?.write(JSON.stringify(next));
    } catch {
      // A full disk must not turn one error into two; the log stays in memory.
    }
    for (const listener of listeners) listener();
  };
  return {
    report(error, source) {
      const found = classify(error);
      if (isNoise(error)) return found;
      const { name, message, stack } = read(error);
      const entry: LogEntry = {
        at: now().toISOString(),
        source,
        code: found.code,
        name: redact(name, 60),
        detail: redact(message),
        stack: stack
          .split("\n")
          .filter((line) => /^\s*at |@/.test(line))
          .slice(0, 6)
          .map((line) => redact(line.trim(), 160)),
        count: 1,
      };
      const same = entries.find(
        (e) => e.source === source && e.name === entry.name && e.detail === entry.detail,
      );
      set(
        [{ ...entry, count: (same?.count ?? 0) + 1 }, ...entries.filter((e) => e !== same)].slice(
          0,
          max,
        ),
      );
      return found;
    },
    entries: () => entries,
    clear: () => set([]),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function load(storage: LogStorage | undefined, max: number): LogEntry[] {
  try {
    const stored: unknown = JSON.parse(storage?.read() ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored
      .filter(
        (e): e is LogEntry =>
          typeof e?.at === "string" &&
          typeof e.source === "string" &&
          typeof e.detail === "string" &&
          Array.isArray(e.stack) &&
          typeof e.count === "number" &&
          e.code in PROBLEMS,
      )
      .slice(0, max);
  } catch {
    return [];
  }
}

/** Runs again after a pause, only for problems that can pass by themselves. Throws the last error. */
export async function withRetry<T>(
  run: () => Promise<T>,
  {
    delays = [200, 1000, 3000],
    wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  }: { delays?: readonly number[]; wait?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  for (const delay of delays) {
    try {
      return await run();
    } catch (error) {
      if (!classify(error).transient) throw error;
      await wait(delay);
    }
  }
  return run();
}
