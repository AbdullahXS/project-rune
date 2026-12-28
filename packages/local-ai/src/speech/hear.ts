/** Speech into words with times, with Whisper. */
import { LocalAiError } from "../errors.ts";
import { floats, longs, type Net, type Tensor } from "../runtime.ts";
import { attention, warp } from "./align.ts";
import type { Word } from "./cues.ts";
import { BANDS, FRAMES, mel, RATE } from "./mel.ts";
import * as T from "./tokens.ts";
import { type Batch, back } from "./voice.ts";

/** The parts of a model that differ with its size. */
export interface SpeechShape {
  layers: number;
  heads: number;
  /** Numbers in one head. */
  width: number;
  /** Heads that follow the sound while writing, as [layer, head]; found by the authors. */
  align: readonly (readonly [number, number])[];
}
export interface SpeechNets {
  encoder: Net;
  decoder: Net;
  tokens: T.Tokens;
  shape: SpeechShape;
}
const VOCABULARY = 51865;
/** Columns of attention: 20 ms each. */
const COLUMNS = FRAMES / 2;
const MOST = 220;

interface Written {
  ids: number[];
  /** Per token, per head: where the model looked. The last row belongs to the end. */
  looked: Float32Array[][];
  /** Mean logarithm of the chances of what was written. */
  certainty: number;
  noSpeech: number;
  loops: boolean;
}

/** One pass of at most 30 s. */
class Pass {
  private readonly nets: SpeechNets;
  private readonly hidden: Tensor;
  private past: Record<string, Tensor> = {};
  constructor(nets: SpeechNets, hidden: Tensor) {
    this.nets = nets;
    this.hidden = hidden;
    this.clear();
  }

  private clear() {
    const { layers, heads, width } = this.nets.shape;
    this.past = {};
    for (let l = 0; l < layers; l++) {
      for (const side of ["decoder", "encoder"]) {
        for (const kind of ["key", "value"]) {
          this.past[`past_key_values.${l}.${side}.${kind}`] = floats(new Float32Array(), [
            1,
            heads,
            0,
            width,
          ]);
        }
      }
    }
  }

  private async step(ids: readonly number[], first: boolean) {
    const { decoder, shape } = this.nets;
    const layers = [...new Set(shape.align.map(([l]) => l))];
    const keep = Object.keys(this.past).map((name) => name.replace("past_key_values", "present"));
    const r = await decoder.run(
      {
        input_ids: longs(ids, [1, ids.length]),
        encoder_hidden_states: this.hidden,
        ...this.past,
        use_cache_branch: { type: "bool", data: Uint8Array.of(first ? 0 : 1), dims: [1] },
      },
      // What was heard does not change; its part of the memory is taken from the first step.
      [
        "logits",
        ...keep.filter((n) => first || n.includes("decoder")),
        ...layers.map((l) => `cross_attentions.${l}`),
      ],
    );
    for (const name of keep) {
      const next = r[name];
      if (next) this.past[name.replace("present", "past_key_values")] = next;
    }
    const all = r.logits?.data;
    if (!(all instanceof Float32Array)) throw new LocalAiError("failed");
    const looked = shape.align.map(([l, h]) => {
      const a = r[`cross_attentions.${l}`] as Tensor;
      const row = (h * ids.length + ids.length - 1) * COLUMNS;
      return (a.data as Float32Array).slice(row, row + COLUMNS);
    });
    return { logits: (at: number) => all.subarray(at * VOCABULARY, (at + 1) * VOCABULARY), looked };
  }

  async language(): Promise<{ code: string; chance: number }> {
    const { logits } = await this.step([T.START], true);
    this.clear();
    const values = logits(0);
    let best = T.LANGUAGE_TOKENS[0] as number;
    let sum = 0;
    const top = Math.max(...T.LANGUAGE_TOKENS.map((t) => values[t] as number));
    for (const t of T.LANGUAGE_TOKENS) {
      sum += Math.exp((values[t] as number) - top);
      if ((values[t] as number) > (values[best] as number)) best = t;
    }
    return { code: T.languageOf(best), chance: 1 / sum };
  }

  async write(
    language: string,
    translate: boolean,
    warmth: number,
    most: number,
    random: () => number,
  ): Promise<Written> {
    this.clear();
    const prompt = [
      T.START,
      T.languageToken(language) as number,
      translate ? T.TRANSLATE : T.WRITE,
      T.NO_TIMES,
    ];
    const out: Written = { ids: [], looked: [], certainty: 0, noSpeech: 0, loops: false };
    let { logits, looked } = await this.step(prompt, true);
    out.noSpeech = chance(logits(0), T.NO_SPEECH);
    let row = logits(prompt.length - 1);
    let sum = 0;
    for (;;) {
      const values = row;
      for (const t of T.NEVER) values[t] = Number.NEGATIVE_INFINITY;
      if (!out.ids.length) for (const t of T.NOT_FIRST) values[t] = Number.NEGATIVE_INFINITY;
      values.fill(Number.NEGATIVE_INFINITY, T.START);
      const { token, log } = pick(values, warmth, random);
      out.looked.push(looked);
      sum += log;
      if (token === T.END) break;
      out.ids.push(token);
      if (looping(out.ids)) {
        out.loops = true;
        break;
      }
      if (out.ids.length >= most) break;
      ({ logits, looked } = await this.step([token], false));
      row = logits(0);
    }
    out.certainty = sum / (out.ids.length + 1);
    return out;
  }
}

function chance(values: Float32Array, token: number): number {
  let top = Number.NEGATIVE_INFINITY;
  for (const v of values) if (v > top) top = v;
  let sum = 0;
  for (const v of values) sum += Math.exp(v - top);
  return Math.exp((values[token] as number) - top) / sum;
}

function pick(values: Float32Array, warmth: number, random: () => number) {
  let token = 0;
  for (let i = 1; i < values.length; i++) {
    if ((values[i] as number) > (values[token] as number)) token = i;
  }
  const top = values[token] as number;
  let sum = 0;
  for (const v of values) sum += Math.exp(v - top);
  if (warmth > 0) {
    let all = 0;
    for (const v of values) all += Math.exp((v - top) / warmth);
    let r = random() * all;
    for (let i = 0; i < values.length; i++) {
      r -= Math.exp(((values[i] as number) - top) / warmth);
      if (r <= 0) {
        token = i;
        break;
      }
    }
  }
  return { token, log: (values[token] as number) - top - Math.log(sum) };
}

/** The same few tokens over and over: the known way in which these models get stuck. */
export function looping(ids: readonly number[]): boolean {
  for (let size = 1; size <= 16; size++) {
    const times = size === 1 ? 8 : size < 4 ? 5 : 3;
    if (ids.length < size * times) continue;
    let same = true;
    for (let i = ids.length - size * (times - 1); i < ids.length && same; i++) {
      same = ids[i] === ids[i - size];
    }
    if (same) return true;
  }
  return false;
}

export interface HearOptions {
  /** A code such as "de"; without it the language is recognised. */
  language?: string | undefined;
  /** Into English, whatever is spoken. */
  translate?: boolean;
  onProgress?(share: number): void;
}

export async function hear(
  nets: SpeechNets,
  all: readonly Batch[],
  options: HearOptions = {},
): Promise<{ words: Word[]; language: string }> {
  const words: Word[] = [];
  let language = options.language;
  if (language && T.languageToken(language) === undefined) throw new LocalAiError("unsupported");
  const total = all.reduce((n, b) => n + b.samples.length, 0);
  let done = 0;
  let seed = 7;
  // The same sound gives the same words every time.
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (const batch of all) {
    const { last_hidden_state } = await nets.encoder.run({
      input_features: floats(mel(batch.samples), [1, BANDS, FRAMES]),
    });
    const pass = new Pass(nets, last_hidden_state as Tensor);
    if (!language) {
      const found = await pass.language();
      // An unclear start (a name, a laugh) does not decide for the whole film.
      if (found.chance > 0.5 || batch === all.at(-1)) language = found.code;
      else language = undefined;
      const now = found.code;
      add(await best(pass, now, batch), batch, now);
    } else add(await best(pass, language, batch), batch, language);
    done += batch.samples.length;
    options.onProgress?.(done / total);
  }
  return { words, language: language ?? "en" };

  async function best(pass: Pass, code: string, batch: Batch): Promise<Written | null> {
    // Nobody speaks more than about nine tokens a second.
    const most = Math.min(MOST, Math.ceil((batch.samples.length / RATE) * 9) + 12);
    let chosen: Written | null = null;
    for (const warmth of [0, 0.4, 0.8]) {
      const tried = await pass.write(code, options.translate ?? false, warmth, most, random);
      if (tried.noSpeech > 0.6 && tried.certainty < -1) return null;
      if (
        !chosen ||
        (chosen.loops && !tried.loops) ||
        (chosen.loops === tried.loops && tried.certainty > chosen.certainty)
      ) {
        chosen = tried;
      }
      if (!tried.loops && tried.certainty > -1) break;
    }
    // Better nothing than the same words forty times.
    return chosen?.loops ? null : chosen;
  }

  function add(written: Written | null, batch: Batch, code: string) {
    if (!written?.ids.length) return;
    const columns = Math.max(1, Math.min(COLUMNS, Math.ceil(batch.samples.length / 320)));
    const rows = written.looked.length;
    const begins = warp(attention(written.looked, columns), rows, columns);
    const groups = nets.tokens.words(written.ids, T.spaced(options.translate ? "en" : code));
    for (const { text, from, to } of groups) {
      if (!text.trim()) continue;
      const a = (begins[from] as number) / 50;
      const b = to < rows ? (begins[to] as number) / 50 : batch.samples.length / RATE;
      words.push({ text, ...placed(batch.parts, a, Math.max(b, a + 0.02)) });
    }
  }
}

/** Into the times of the whole sound; a word that seems to span a pause belongs to its larger part. */
export function placed(
  parts: Batch["parts"],
  a: number,
  b: number,
): { start: number; end: number } {
  let best = parts[0] as Batch["parts"][number];
  let most = -1;
  for (const p of parts) {
    const share = Math.min(b, p.at + p.end - p.start) - Math.max(a, p.at);
    if (share > most) {
      most = share;
      best = p;
    }
  }
  const only = [best];
  const start = back(only, a);
  return { start, end: Math.max(start + 0.02, back(only, b)) };
}
