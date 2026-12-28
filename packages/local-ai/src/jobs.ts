/** The work of the worker: opens the model a job needs, runs it, keeps it for the next one. */
import { found, subjectOf } from "./background.ts";
import { readModel } from "./check.ts";
import { enlarge } from "./enlarge.ts";
import { LocalAiError } from "./errors.ts";
import { refine } from "./matte.ts";
import { type ModelFile, type ModelId, modelById } from "./models.ts";
import { type Look, look, pick } from "./pick.ts";
import type { Pixels } from "./pixels.ts";
import { type JobName, type Jobs, modelFor, type PictureIn, type Stage } from "./protocol.ts";
import { type Device, hasGpu, type LoadedNet, openNet, type RuntimeOptions } from "./runtime.ts";
import { cuesOf } from "./speech/cues.ts";
import { hear, type SpeechShape } from "./speech/hear.ts";
import { Tokens } from "./speech/tokens.ts";
import { batches, spansOf, voiceIn } from "./speech/voice.ts";

const WHISPER_BASE: SpeechShape = {
  layers: 6,
  heads: 8,
  width: 64,
  align: [
    [3, 1],
    [4, 2],
    [4, 3],
    [4, 7],
    [5, 1],
    [5, 2],
    [5, 4],
    [5, 6],
  ],
};
/** Edges as SAM draws them are close already; what lies further out belongs to something else. */
const PICK_REACH = 0.01;
const LARGEST_PICTURE = 48_000_000;

export type Tell = (stage: Stage, share: number) => void;

export async function decodePicture(picture: PictureIn): Promise<Pixels> {
  if (!(picture instanceof Blob)) {
    if (picture.data.length !== picture.width * picture.height * 4)
      throw new LocalAiError("failed");
    return picture;
  }
  const bitmap = await createImageBitmap(picture);
  const { width, height } = bitmap;
  try {
    if (width * height > LARGEST_PICTURE) throw new LocalAiError("memory");
    const context = new OffscreenCanvas(width, height).getContext("2d", {
      willReadFrequently: true,
    });
    if (!context) throw new LocalAiError("unsupported");
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    return { width, height, data: data as Uint8ClampedArray<ArrayBuffer> };
  } finally {
    bitmap.close();
  }
}

export class Workshop {
  private readonly options: RuntimeOptions;
  private nets = new Map<string, LoadedNet>();
  private model: ModelId | null = null;
  private seen: { key: string; look: Look } | null = null;
  private picture: { key: string; pixels: Pixels } | null = null;
  constructor(options: RuntimeOptions) {
    this.options = options;
  }

  async run<J extends JobName>(
    job: J,
    input: Jobs[J]["in"],
    files: Blob[],
    cpu: boolean,
    tell: Tell,
  ): Promise<Jobs[J]["out"]> {
    const id = modelFor(job, input);
    if (this.model !== id) await this.empty();
    this.model = id;
    const wanted: Device = !cpu && modelById(id).best === "gpu" && (await hasGpu()) ? "gpu" : "cpu";
    const work = (device: Device) => this.does(job, input, files, device, tell);
    try {
      return (await work(wanted)) as Jobs[J]["out"];
    } catch (error) {
      if (wanted === "cpu") throw error;
      // Too little graphics memory, a missing feature, a faulty driver: the processor can do it.
      await this.empty();
      this.model = id;
      return (await work("cpu")) as Jobs[J]["out"];
    }
  }

  async empty(): Promise<void> {
    for (const net of this.nets.values()) await net.release().catch(() => {});
    this.nets.clear();
    this.seen = this.picture = null;
    this.model = null;
  }

  private async net(files: Blob[], index: number, device: Device): Promise<LoadedNet> {
    const file = modelById(this.model as ModelId).files[index];
    const blob = files[index];
    if (!file || !blob) throw new LocalAiError("missing");
    const known = this.nets.get(file.name);
    if (known?.device === device) return known;
    const net = await openNet(this.options, await readModel(blob, file), device);
    this.nets.set(file.name, net);
    return net;
  }

  private async close(files: Blob[], index: number, device: Device) {
    const net = await this.net(files, index, device);
    this.nets.delete((modelById(this.model as ModelId).files[index] as { name: string }).name);
    await net.release();
  }

  private async does(
    job: JobName,
    input: Jobs[JobName]["in"],
    files: Blob[],
    device: Device,
    tell: Tell,
  ): Promise<Jobs[JobName]["out"]> {
    tell("loading", 0);
    if (job === "subject") {
      const { picture, kind, detail } = input as Jobs["subject"]["in"];
      const pixels = await decodePicture(picture);
      const net = await this.net(files, 0, device);
      tell("working", 0.1);
      const mask = await subjectOf(net, pixels, kind);
      if (!found(mask)) throw new LocalAiError("nothing");
      tell("working", 0.8);
      return { matte: refine(pixels, mask, { detail: detail ?? 1 }), device };
    }
    if (job === "pick") {
      const { picture, key, points, detail } = input as Jobs["pick"]["in"];
      if (this.picture?.key !== key) {
        this.seen = null;
        this.picture = { key, pixels: await decodePicture(picture) };
      }
      const { pixels } = this.picture as { pixels: Pixels };
      if (!this.seen) {
        const encoder = await this.net(files, 0, device);
        tell("working", 0.1);
        this.seen = { key, look: await look(encoder, pixels) };
        // Only needed once per picture, and the larger of the two.
        await this.close(files, 0, device);
      }
      const decoder = await this.net(files, 1, device);
      tell("working", 0.8);
      const { guesses, best } = await pick(decoder, this.seen.look, points);
      return {
        mattes: guesses.map((g) =>
          refine(pixels, g.mask, { detail: detail ?? 1, reach: PICK_REACH }),
        ),
        best,
        device,
      };
    }
    if (job === "enlarge") {
      const { picture, factor, clean } = input as Jobs["enlarge"]["in"];
      const pixels = await decodePicture(picture);
      const net = await this.net(files, 0, device);
      const done = await enlarge(net, pixels, {
        factor,
        ...(clean !== undefined && { clean }),
        onProgress: (share) => tell("working", share),
      });
      return { picture: done, device };
    }
    const { samples, language, translate } = input as Jobs["speech"]["in"];
    const listener = await this.net(files, 3, "cpu");
    const voice = await voiceIn(listener, samples, (share) => tell("working", share * 0.1));
    await this.close(files, 3, "cpu");
    const all = batches(samples, spansOf(voice, samples.length / 16000));
    if (!all.length) throw new LocalAiError("nothing", "Nobody speaks in this.");
    const model = modelById("speech").files[2] as ModelFile;
    const vocabulary = JSON.parse(
      new TextDecoder().decode(await readModel(files[2] as Blob, model)),
    ) as Record<string, number>;
    const heard = await hear(
      {
        encoder: await this.net(files, 0, "cpu"),
        decoder: await this.net(files, 1, "cpu"),
        tokens: new Tokens(vocabulary),
        shape: WHISPER_BASE,
      },
      all,
      {
        language,
        translate: translate ?? false,
        onProgress: (share) => tell("working", 0.1 + share * 0.9),
      },
    );
    return { cues: cuesOf(heard.words), language: heard.language };
  }
}
