/** The screen's side of the worker: calls with answers, and what the worker reports. */
import type { Editor, Histogram, Rect } from "@rune/raster";
import { sweep } from "./disk.ts";
import type { Command, FromWorker, Jobs, PhotoState, Shown, ToWorker } from "./protocol.ts";

/** The message is meant for the person. */
export class Refused extends Error {}

export interface Ants {
  edges: Int32Array;
  at: Rect;
  scale: number;
}
export interface Reports {
  state(state: PhotoState): void;
  thumb(key: string, picture: ImageBitmap): void;
  histogram(h: Histogram): void;
  ants(a: Ants): void;
  progress(share: number): void;
  /** Calls under way, or parts of the screen not drawn yet. */
  busy(on: boolean): void;
  /** Something went wrong in a call nobody waits for, or the worker stopped. */
  problem(message: string, lost: boolean): void;
}

type Args<K extends Command> = Parameters<Editor[K]>;
type Value<K extends Command> = ReturnType<Editor[K]>;

export class PhotoClient {
  private readonly worker: Worker;
  private readonly waiting = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void }
  >();
  private readonly latest = new Map<string, (() => Promise<unknown>) | null>();
  private readonly reports: Reports;
  private last = 0;
  private drawing = false;
  private over = false;

  constructor(reports: Reports) {
    this.reports = reports;
    this.worker = new Worker(new URL("./photo.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.hear(data);
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.fail(new Error("The photo editor stopped. This can happen when memory runs out."));
    };
  }

  private fail(error: Error): void {
    if (this.over) return;
    this.over = true;
    for (const w of this.waiting.values()) w.reject(error);
    this.waiting.clear();
    this.worker.terminate();
    this.reports.problem(error.message, true);
  }

  private hear(m: FromWorker): void {
    const { reports } = this;
    switch (m.type) {
      case "done":
        this.waiting.get(m.id)?.resolve(m.value);
        this.waiting.delete(m.id);
        break;
      case "failed":
        this.waiting
          .get(m.id)
          ?.reject(
            m.refused
              ? new Refused(m.message)
              : new Error(
                  /memory|allocation/i.test(m.message)
                    ? "There is not enough memory for this."
                    : "This did not work.",
                ),
          );
        this.waiting.delete(m.id);
        break;
      case "state":
        reports.state(m.state);
        break;
      case "thumb":
        reports.thumb(`${m.id}/${m.of}`, m.picture);
        break;
      case "histogram":
        reports.histogram(m.histogram);
        break;
      case "ants":
        reports.ants(m);
        break;
      case "progress":
        reports.progress(m.share);
        break;
      case "settled":
        this.drawing = false;
        break;
    }
    reports.busy(this.drawing || this.waiting.size > 0);
  }

  private post(message: ToWorker, transfer: Transferable[] = []): void {
    if (!this.over) this.worker.postMessage(message, transfer);
  }
  private ask(name: Command | keyof Jobs, args: unknown[]): Promise<unknown> {
    if (this.over) return Promise.reject(new Error("The photo editor stopped."));
    const id = ++this.last;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.reports.busy(true);
      this.post({ type: "call", id, name, args });
    });
  }

  screen(canvas: OffscreenCanvas): void {
    this.post({ type: "screen", canvas }, [canvas]);
  }
  view(view: Shown): void {
    this.post({ type: "view", view });
  }
  compare(on: boolean): void {
    this.post({ type: "compare", on });
  }

  call<K extends Command>(name: K, ...args: Args<K>): Promise<Value<K>> {
    return this.ask(name, args) as Promise<Value<K>>;
  }
  job<K extends keyof Jobs>(name: K, ...args: Parameters<Jobs[K]>): Promise<ReturnType<Jobs[K]>> {
    return this.ask(name, args) as Promise<ReturnType<Jobs[K]>>;
  }
  /** A call nobody waits for; what goes wrong is reported. */
  send<K extends Command>(name: K, ...args: Args<K>): void {
    this.call(name, ...args).catch((e: Error) => {
      if (!this.over) this.reports.problem(e.message, false);
    });
  }
  /** For sliders and drags: while one call is under way, only the newest next one is kept. */
  live<K extends Command>(key: string, name: K, ...args: Args<K>): void {
    const run = () => this.call(name, ...args);
    if (this.latest.has(key)) {
      this.latest.set(key, run);
      return;
    }
    this.latest.set(key, null);
    void (async () => {
      let next: (() => Promise<unknown>) | null = run;
      while (next) {
        try {
          await next();
        } catch (e) {
          if (!this.over) this.reports.problem((e as Error).message, false);
        }
        next = this.latest.get(key) ?? null;
        this.latest.set(key, null);
      }
      this.latest.delete(key);
      for (const resolve of this.idle.splice(0)) resolve();
    })();
  }
  private readonly idle: (() => void)[] = [];
  /** Once every `live` call has gone through. */
  async rest(): Promise<void> {
    while (this.latest.size) await new Promise<void>((done) => this.idle.push(done));
  }

  close(): void {
    this.over = true;
    this.worker.terminate();
    // Its file is let go a moment later. If not, the next visit removes it.
    setTimeout(sweep, 2000);
    for (const w of this.waiting.values()) w.reject(new Error("Closed"));
    this.waiting.clear();
  }
}
