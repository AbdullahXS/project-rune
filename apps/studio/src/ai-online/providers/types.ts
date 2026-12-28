import type { Model, ProviderId } from "../settings.ts";
import type { ServerEvent } from "../sse.ts";

/** Plain JSON Schema, of the few kinds every service accepts. */
export type JsonSchema = Record<string, unknown>;

export interface Picture {
  mime: "image/jpeg";
  base64: string;
  width: number;
  height: number;
}

export interface Question {
  model: Model;
  /** What Rune asks for. The only text the model should take instructions from. */
  rules: string;
  /** The person's request and the material it is about, as JSON. */
  text: string;
  pictures: readonly Picture[];
  schema: JsonSchema;
  /** Most tokens the answer may take. */
  most: number;
}

export type Ending = "whole" | "cut" | "refused" | "broken";

/** What one event of the stream says. */
export interface Piece {
  text?: string;
  input?: number;
  output?: number;
  ending?: Ending;
  error?: string;
}

/** Another service is one more of these, plus its address and headers where the key is kept. */
export interface Provider {
  id: ProviderId;
  body(question: Question, base: string): Record<string, unknown>;
  read(event: ServerEvent): Piece;
  models(list: unknown): Model[];
}

type Loose = Record<string, unknown>;
export const object = (value: unknown): Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : {};
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
export const string = (value: unknown, most = 200): string =>
  typeof value === "string" ? value.slice(0, most) : "";
export const json = (text: string): Loose => {
  try {
    return object(JSON.parse(text));
  } catch {
    return {};
  }
};
/** For services that cannot be held to a form: they are told it. */
export const withForm = (rules: string, schema: JsonSchema) =>
  `${rules}\nAnswer with one JSON object that fits this JSON Schema, and nothing else:\n${JSON.stringify(schema)}`;
/** Leaves out what is not known, so that it never overwrites what is. */
export function piece(parts: { [K in keyof Piece]: Piece[K] | undefined }): Piece {
  return Object.fromEntries(Object.entries(parts).filter(([, v]) => v !== undefined));
}
