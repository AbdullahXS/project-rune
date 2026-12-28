import type { Reason } from "./errors.ts";
import type { ModelId } from "./models.ts";
import type { Point } from "./pick.ts";
import type { Matte, Pixels } from "./pixels.ts";
import type { Device } from "./runtime.ts";
import type { Cue } from "./speech/cues.ts";

/** A picture as a file, or as pixels from another tool. */
export type PictureIn = Blob | Pixels;

export interface MaskOptions {
  /** 0 keeps the model's soft edge, 1 follows hair and fur. */
  detail?: number;
}
export interface MaskOut {
  matte: Matte;
  /** The same as a small mask, before the edge was worked out: for another try with other settings. */
  device: Device;
}
export interface PickOut {
  /** From the smallest part to the whole. */
  mattes: Matte[];
  best: number;
  device: Device;
}
export interface EnlargeOut {
  picture: Pixels;
  device: Device;
}
export interface SpeechOut {
  cues: Cue[];
  language: string;
}

/** What each job takes and gives. */
export interface Jobs {
  subject: { in: { picture: PictureIn; kind: "anything" | "people" } & MaskOptions; out: MaskOut };
  /** `key` names the picture, so that a second click does not start from nothing. */
  pick: { in: { picture: PictureIn; key: string; points: Point[] } & MaskOptions; out: PickOut };
  enlarge: { in: { picture: PictureIn; factor: 2 | 4; clean?: number }; out: EnlargeOut };
  /** One channel at 16 kHz. */
  speech: {
    in: { samples: Float32Array; language?: string; translate?: boolean };
    out: SpeechOut;
  };
}
export type JobName = keyof Jobs;

/** Model each job needs. */
export const modelFor = <J extends JobName>(job: J, input: Jobs[J]["in"]): ModelId => {
  if (job === "subject") return (input as Jobs["subject"]["in"]).kind;
  return job === "pick" ? "click" : (job as "enlarge" | "speech");
};

export type Stage = "loading" | "working";
export interface ToWorker {
  id: number;
  job: JobName;
  input: Jobs[JobName]["in"];
  files: Blob[];
  /** Never use the graphics chip. */
  cpu: boolean;
}
export type FromWorker =
  | { id: number; stage: Stage; share: number }
  | { id: number; out: Jobs[JobName]["out"] }
  | { id: number; reason: Reason; detail: string };
