/** The app's one error log. It stays on this device; see docs/architecture/0017-local-engine.md. */
import { createErrorLog, type Problem } from "@rune/engine/errors";

const KEY = "rune.diagnostics";

export const errorLog = createErrorLog({
  storage: {
    read: () => localStorage.getItem(KEY),
    write: (text) => localStorage.setItem(KEY, text),
  },
});

/** Logs and classifies. Use this instead of console.error; `source` names the part, never content. */
export function reportError(error: unknown, source: string): Problem {
  if (import.meta.env.DEV) console.error(source, error);
  return errorLog.report(error, source);
}

/** Errors nobody caught. Once per window. */
export function installErrorHandlers(target: Window = window): () => void {
  const onError = (e: ErrorEvent) => void errorLog.report(e.error ?? e.message, "window");
  const onRejection = (e: PromiseRejectionEvent) => void errorLog.report(e.reason, "promise");
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
