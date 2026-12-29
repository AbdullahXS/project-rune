/** Languages to choose from, by their English names. */
const TAGS =
  "af sq am ar hy az eu be bn bs bg ca zh-Hans zh-Hant hr cs da nl en en-GB en-US et fil fi fr fr-CA gl ka de de-AT de-CH el gu he hi hu is id ga it ja kn kk km ko ky lo lv lt mk ms ml mt mr mn ne nb fa pl pt pt-BR pa ro ru sr sk sl so es es-MX sw sv ta te th tr uk ur uz vi cy zu".split(
    " ",
  );
const names = new Intl.DisplayNames(["en"], { type: "language", languageDisplay: "standard" });

export function languageName(tag: string): string {
  try {
    return names.of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** With the ones a design already has, however rare they are. */
export const languageOptions = (used: readonly string[] = []) =>
  [...new Set([...TAGS, ...used])]
    .map((value) => ({ value, label: languageName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label, "en"));
