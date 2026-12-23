import { EFFECT_TYPES, EFFECTS, type EffectType } from "@rune/document";

/** The effects as the add menu lists them: by group, narrowed by a search. */
export function effectGroups(search: string): { group: string; types: EffectType[] }[] {
  const needle = search.trim().toLowerCase();
  const match = (t: EffectType) =>
    !needle || `${EFFECTS[t].label} ${EFFECTS[t].group}`.toLowerCase().includes(needle);
  return [...new Set(EFFECT_TYPES.map((t) => EFFECTS[t].group as string))].flatMap((group) => {
    const types = EFFECT_TYPES.filter((t) => EFFECTS[t].group === group && match(t));
    return types.length ? [{ group, types }] : [];
  });
}
