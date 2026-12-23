/** What the design worker is asked and what it answers. */
import type { Operation, RuneDocument } from "@rune/document";
import type { Adapted } from "@rune/engine/frames";
import type { Candidate, GenerateRequest } from "@rune/engine/generate";

export interface StyleChoice {
  styleId: string;
  seed: number;
  mode?: "light" | "dark" | undefined;
  pageIds?: string[] | undefined;
}

export type Job =
  | { type: "generate"; request: GenerateRequest }
  | { type: "versions"; doc: RuneDocument; pageId: string; seed: number }
  | { type: "adapt"; doc: RuneDocument; pageId: string; width: number; height: number }
  | { type: "style"; doc: RuneDocument; choice: StyleChoice };

export interface Styled {
  operations: Operation[];
  preview: RuneDocument;
}

export interface Results {
  generate: Candidate[];
  versions: Candidate[];
  adapt: Adapted;
  style: Styled;
}

export type ToWorker = { id: number; job: Job } | { id: number; cancel: true };
export type FromWorker =
  | { id: number; done: number }
  | { id: number; result: Results[Job["type"]] }
  | { id: number; error: string };
