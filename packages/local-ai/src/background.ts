/** What in a picture is the subject: one share per pixel, small, for `refine` to finish. */
import { LocalAiError } from "./errors.ts";
import { type Field, type Pixels, planes } from "./pixels.ts";
import { floats, type Net, sane } from "./runtime.ts";

const IMAGENET = { mean: [0.485, 0.456, 0.406], deviation: [0.229, 0.224, 0.225] };
const EVEN = { mean: [0.5, 0.5, 0.5], deviation: [0.5, 0.5, 0.5] };

export type SubjectKind = "anything" | "people";

/** The size a picture is shown to the portrait model: whole steps of 32, the short side near 512. */
export function portraitSize(width: number, height: number): [number, number] {
  const k = Math.min(512 / Math.min(width, height), 1024 / Math.max(width, height));
  const step = (v: number) => Math.max(32, Math.round((v * k) / 32) * 32);
  return [step(width), step(height)];
}

export async function subjectOf(net: Net, picture: Pixels, kind: SubjectKind): Promise<Field> {
  const [width, height] =
    kind === "people" ? portraitSize(picture.width, picture.height) : [1024, 1024];
  const { mean, deviation } = kind === "people" ? EVEN : IMAGENET;
  const input = planes(picture, [width, height], mean, deviation);
  const [name] = net.inputs;
  const out = await net.run({ [name as string]: floats(input, [1, 3, height, width]) });
  const data = Object.values(out)[0]?.data;
  if (!(data instanceof Float32Array) || data.length !== width * height || !sane(data)) {
    throw new LocalAiError("failed");
  }
  // The general model answers with logits, the portrait model with shares.
  if (kind === "anything")
    for (let i = 0; i < data.length; i++) data[i] = 1 / (1 + Math.exp(-(data[i] as number)));
  return { width, height, data };
}

/** Whether there is a subject at all: neither nothing nor everything. */
export function found(mask: Field): boolean {
  let sum = 0;
  let sure = 0;
  for (const v of mask.data) {
    sum += v;
    if (v > 0.8) sure++;
  }
  return sure / mask.data.length > 0.0005 && sum / mask.data.length < 0.985;
}
