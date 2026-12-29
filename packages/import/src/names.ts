/** What the name of a font inside a file says: `ABCDEF+OpenSans-SemiBoldItalic`. */
export interface FontName {
  family: string;
  weight: number;
  italic: boolean;
}

const WEIGHTS: [RegExp, number][] = [
  [/(?:extra|ultra)[\s-]?light/i, 200],
  [/(?:semi|demi)[\s-]?bold|\bdemi\b/i, 600],
  [/(?:extra|ultra)[\s-]?bold/i, 800],
  [/thin|hairline/i, 100],
  [/light/i, 300],
  [/medium/i, 500],
  [/black|heavy/i, 900],
  [/bold/i, 700],
  [/regular|roman|book|normal/i, 400],
];
const STYLE =
  /(?:extra|ultra|semi|demi)?[\s-]?(?:thin|hairline|light|regular|normal|book|medium|bold|black|heavy)|demi|italic|oblique|roman|\bit\b/gi;

const spaced = (name: string) =>
  name
    .replace(/_/g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();

export function readFontName(raw: string): FontName {
  const name = raw.replace(/^[A-Z]{6}\+/, "").trim();
  // Behind the dash or comma stands the style, and only the style.
  const cut = /^(.+?)[-,](.+)$/.exec(name);
  const tail = (cut?.[2] ?? "").replace(/(?:PS)?MT$|PS$/, "");
  const isStyle = spaced(tail).replace(STYLE, "").replace(/[\s-]/g, "") === "";
  let family = (cut && isStyle ? (cut[1] as string) : name).replace(/(?:PS)?MT$|PS$/, "");
  let style = cut && isStyle ? spaced(tail) : "";
  if (!style) {
    // `Lato Bold`, `ArialBold`: words at the end, but never the whole name.
    const words = spaced(family.replaceAll("-", " ")).split(" ");
    const said: string[] = [];
    while (words.length > 1 && (words.at(-1) as string).replace(STYLE, "") === "") {
      const word = words.pop() as string;
      // `Times New Roman` with nothing behind it.
      if (/^roman$/i.test(word)) {
        words.push(word);
        break;
      }
      said.unshift(word);
      if (/^(?:extra|ultra|semi|demi)$/i.test(words.at(-1) ?? ""))
        said.unshift(words.pop() as string);
    }
    family = words.join(" ");
    style = said.join(" ");
  }
  const weight = WEIGHTS.find(([test]) => test.test(style))?.[1] ?? 400;
  return {
    family: spaced(family) || name,
    weight,
    italic: /italic|oblique|\bit\b/i.test(style),
  };
}
