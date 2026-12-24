/** Reading answers from outside without trusting their shape. */
export type Json = Record<string, unknown>;

export const record = (value: unknown): Json =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};

export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const text = (value: unknown, max = 200): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

export const words = (query: string): string[] =>
  query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);

/** `for` over `items`, a few at a time; one that fails is left out. */
export async function gather<T, R>(
  items: readonly T[],
  atOnce: number,
  work: (item: T) => Promise<R | null>,
): Promise<R[]> {
  const out: (R | null)[] = items.map(() => null);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        out[at] = await work(items[at] as T).catch(() => null);
      }
    }),
  );
  return out.filter((v): v is R => v !== null);
}
