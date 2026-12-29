import { z } from "zod";
import { NodeIdSchema, PageIdSchema, SafeHrefSchema } from "./primitives.ts";
import { MAX_TEXT, TextRunsSchema } from "./text.ts";

/** One design that holds its words in several languages. The design itself is in `meta.lang`. */
export const LanguageTagSchema = z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);

export const WordsSchema = z.strictObject({
  /** The text, or the label of a button. */
  text: z.string().max(MAX_TEXT),
  runs: TextRunsSchema.optional(),
  /** What it was translated from. When the design says something else now, it is out of date. */
  of: z.string().max(MAX_TEXT).optional(),
});
export type Words = z.infer<typeof WordsSchema>;

/**
 * Words inside an element, by place: a part of an instance by its id (`n_a.n_b` inside a nested
 * one), a cell of a table as `row.column` from 0, a field of a form by its id, and `caption`,
 * `button` and `thanks`.
 */
export const WordPlaceSchema = z
  .string()
  .regex(/^[A-Za-z0-9_]{1,40}(?:\.[A-Za-z0-9_]{1,40}){0,3}$/);

/** What one element says in another language. What is left out stays as in the design. */
export const TranslationSchema = z.strictObject({
  words: WordsSchema.optional(),
  parts: z.record(WordPlaceSchema, WordsSchema).optional(),
  href: SafeHrefSchema.optional(),
  label: z.string().max(300).optional(),
  alt: z.string().max(1000).optional(),
});
export type Translation = z.infer<typeof TranslationSchema>;

export const PageTranslationSchema = z.strictObject({
  title: z.string().max(120).optional(),
  description: z.string().max(320).optional(),
  /** The words this page puts into elements of its parent page. */
  parts: z.record(NodeIdSchema, WordsSchema).optional(),
});
export type PageTranslation = z.infer<typeof PageTranslationSchema>;

export const LanguageSchema = z.strictObject({
  lang: LanguageTagSchema,
  /** ISO 4217, for amounts of money. */
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
});
export type Language = z.infer<typeof LanguageSchema>;

export const MAX_LANGUAGES = 50;
export const LanguagesSchema = z.strictObject({
  /** The languages besides the design's own, in the order they are offered. */
  list: z.array(LanguageSchema).min(1).max(MAX_LANGUAGES),
  /** By language, then by element. An element that is gone is ignored. */
  texts: z.record(LanguageTagSchema, z.record(NodeIdSchema, TranslationSchema)).optional(),
  pages: z.record(LanguageTagSchema, z.record(PageIdSchema, PageTranslationSchema)).optional(),
});
export type Languages = z.infer<typeof LanguagesSchema>;
