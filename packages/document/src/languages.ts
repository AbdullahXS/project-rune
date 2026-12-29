import type { Issue } from "./integrity.ts";
import type { RuneDocument } from "./schema/document.ts";
import type { Translation, Words } from "./schema/languages.ts";

/** What an element says in a language, or undefined where it is not translated. */
export const translationOf = (
  doc: Pick<RuneDocument, "languages">,
  lang: string,
  nodeId: string,
): Translation | undefined => {
  const texts = doc.languages?.texts;
  const own = texts && Object.hasOwn(texts, lang) ? texts[lang] : undefined;
  return own && Object.hasOwn(own, nodeId) ? own[nodeId] : undefined;
};

/** Every translated text of a project, for what has to look at their formatting. */
export function visitWords(
  doc: Pick<RuneDocument, "languages">,
  visit: (words: Words, at: { lang: string; nodeId: string }) => void,
): void {
  for (const [lang, texts] of Object.entries(doc.languages?.texts ?? {})) {
    for (const [nodeId, { words, parts }] of Object.entries(texts)) {
      if (words) visit(words, { lang, nodeId });
      for (const part of Object.values(parts ?? {})) visit(part, { lang, nodeId });
    }
  }
  for (const [lang, pages] of Object.entries(doc.languages?.pages ?? {})) {
    for (const { parts } of Object.values(pages)) {
      for (const [nodeId, part] of Object.entries(parts ?? {})) visit(part, { lang, nodeId });
    }
  }
}

export function languageIssues(doc: RuneDocument): Issue[] {
  const { languages } = doc;
  if (!languages) return [];
  const out: Issue[] = [];
  const add = (message: string) => out.push({ code: "language", message, path: "languages" });
  const listed = new Set(languages.list.map((l) => l.lang));
  if (listed.size !== languages.list.length) add("A language is listed twice");
  if (listed.has(doc.meta.lang)) add("The design's own language is listed as another one");
  for (const lang of [
    ...Object.keys(languages.texts ?? {}),
    ...Object.keys(languages.pages ?? {}),
  ]) {
    if (!listed.has(lang)) add(`There are words in "${lang}", which is not listed`);
  }
  return out;
}
