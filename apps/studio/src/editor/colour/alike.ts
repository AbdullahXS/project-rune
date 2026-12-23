const flat = (v: unknown): string | undefined =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );

/** Equal values, whatever the order of their keys: saving a document may change it. */
export const alike = (a: unknown, b: unknown): boolean => flat(a) === flat(b);
