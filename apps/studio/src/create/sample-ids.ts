/** Catalogue entries that `samples.ts` builds; apart from it, so that asking costs nothing. */
const IDS = new Set(["film-halo", "film-undertow", "film-vesper", "film-cinder"]);
export const isSample = (id: string) => IDS.has(id);
