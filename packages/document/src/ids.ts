const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export type IdPrefix =
  | "n"
  | "p"
  | "a"
  | "d"
  | "v"
  | "c"
  | "k"
  | "l"
  | "m"
  | "e"
  | "x"
  | "s"
  | "o"
  | "r"
  | "u"
  | "w"
  | InterfaceId;
/** Mode groups, modes, component sets, their properties, variables. */
type InterfaceId = "g" | "i" | "t" | "q" | "y";
export type IdFactory = (prefix: IdPrefix) => string;

type CryptoLike = { getRandomValues<T extends Uint8Array>(array: T): T };

/** Random, URL-safe id such as `n_3fKq9ZxP0aBc`. Uses Web Crypto (browser, Node ≥ 19, WebView2). */
export const createId: IdFactory = (prefix) => {
  const bytes = new Uint8Array(12);
  (globalThis as unknown as { crypto: CryptoLike }).crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ALPHABET.charAt(b % ALPHABET.length);
  return `${prefix}_${out}`;
};

/** Deterministic ids for tests and fixtures: `n_test000001`, `n_test000002`, … */
export function sequentialIds(seed = "test"): IdFactory {
  let i = 0;
  return (prefix) => `${prefix}_${seed}${String(++i).padStart(6, "0")}`;
}
