/** Whisper's special tokens (multilingual models), and its tokens as text. */
export const END = 50257;
export const START = 50258;
const FIRST_LANGUAGE = 50259;
export const TRANSLATE = 50358;
export const WRITE = 50359;
export const NO_SPEECH = 50362;
export const NO_TIMES = 50363;

const CODES =
  "en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su".split(
    " ",
  );
export const languageToken = (code: string): number | undefined => {
  const i = CODES.indexOf(code);
  return i < 0 ? undefined : FIRST_LANGUAGE + i;
};
export const LANGUAGE_TOKENS = CODES.map((_, i) => FIRST_LANGUAGE + i);
export const languageOf = (token: number): string => CODES[token - FIRST_LANGUAGE] ?? "en";

/** Offered by name: the languages Whisper has learnt from most. The others are only recognised. */
export const LANGUAGES: readonly { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "nl", name: "Dutch" },
  { code: "pl", name: "Polish" },
  { code: "ru", name: "Russian" },
  { code: "uk", name: "Ukrainian" },
  { code: "tr", name: "Turkish" },
  { code: "id", name: "Indonesian" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "zh", name: "Chinese" },
  { code: "ca", name: "Catalan" },
  { code: "sv", name: "Swedish" },
  { code: "ar", name: "Arabic" },
];

/** Never written: marks of sound, music and speakers, and every special token (the authors' list). */
export const NEVER = [
  1, 2, 7, 8, 9, 10, 14, 25, 26, 27, 28, 29, 31, 58, 59, 60, 61, 62, 63, 90, 91, 92, 93, 359, 503,
  522, 542, 873, 893, 902, 918, 922, 931, 1350, 1853, 1982, 2460, 2627, 3246, 3253, 3268, 3536,
  3846, 3961, 4183, 4667, 6585, 6647, 7273, 9061, 9383, 10428, 10929, 11938, 12033, 12331, 12562,
  13793, 14157, 14635, 15265, 15618, 16553, 16604, 18362, 18956, 20075, 21675, 22520, 26130, 26161,
  26435, 28279, 29464, 31650, 32302, 32470, 36865, 42863, 47425, 49870, 50254,
];
/** A space or the end, as the very first token. */
export const NOT_FIRST = [220, END];

/** Tokens stand for bytes, written as visible characters (the table of GPT-2). */
function byteOf(): Map<string, number> {
  const map = new Map<string, number>();
  let extra = 0;
  for (let b = 0; b < 256; b++) {
    const shown = (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174;
    map.set(String.fromCodePoint(shown ? b : 256 + extra++), b);
  }
  return map;
}

export class Tokens {
  private readonly bytes: Uint8Array[] = [];
  constructor(vocabulary: Record<string, number>) {
    const table = byteOf();
    for (const [text, id] of Object.entries(vocabulary)) {
      if (!Number.isInteger(id) || id < 0 || id >= END) continue;
      this.bytes[id] = Uint8Array.from(text, (c) => table.get(c) ?? 63);
    }
  }
  text(ids: readonly number[]): string {
    const parts = ids.map((id) => this.bytes[id] ?? new Uint8Array());
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    return new TextDecoder().decode(all);
  }
  /**
   * Groups of tokens that are a word, as [first, past the last]. Punctuation stays with the word
   * before it. Without spaces between words, every complete character stands alone.
   */
  words(ids: readonly number[], spaced: boolean): { text: string; from: number; to: number }[] {
    const out: { text: string; from: number; to: number }[] = [];
    for (let from = 0; from < ids.length; ) {
      let to = from + 1;
      // A character can be spread over several tokens.
      while (to < ids.length && this.text(ids.slice(from, to)).endsWith("\ufffd")) to++;
      const text = this.text(ids.slice(from, to)).replaceAll("\ufffd", "");
      const last = out.at(-1);
      const joins = last && (/^[\p{P}\p{S}]+$/u.test(text) || (spaced && !/^\s/.test(text)));
      if (joins) {
        last.text += text;
        last.to = to;
      } else out.push({ text, from, to });
      from = to;
    }
    return out;
  }
}
export const spaced = (language: string) =>
  !["zh", "ja", "th", "lo", "my", "km", "bo"].includes(language);
