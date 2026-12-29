/** Inks that a machine follows or that lie over the print: they never leave a hole below. */
const ON_TOP =
  /\b(?:(?:thru|kiss|die)[ _-]?)?cut|\bdie(?:line)?\b|\b(?:crease|fold|score|perf|glue|drill|varnish|gloss|matt|laminat|emboss|deboss|foil)/i;
export const liesOnTop = (name: string): boolean => ON_TOP.test(name);
