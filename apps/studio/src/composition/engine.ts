/**
 * The only door to the GPU engine. Loaded on demand, so three and mediabunny stay out of the
 * editor's first load.
 */
export type Engine = typeof import("@rune/render");

let loading: Promise<Engine> | null = null;

export const loadEngine = (): Promise<Engine> => {
  loading ??= import("@rune/render").catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
};
