/** A problem in words for the person. Never holds a key, a question or an answer. */
export class AiProblem extends Error {}
/** Nothing was sent, so nothing was used. */
export class Unreached extends AiProblem {}
export const wordsOf = (error: unknown): string =>
  error instanceof AiProblem ? error.message : "Something went wrong. Nothing was changed.";
export const isStop = (error: unknown): boolean =>
  error instanceof DOMException && error.name === "AbortError";
export const stopped = () => new DOMException("Stopped", "AbortError");
