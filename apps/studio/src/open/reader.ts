/** The screen's side of the workers. A worker that is silent for too long is stopped. */
import type { PdfAs } from "@rune/import";
import type { Answer, DesignJob, PdfJob, PdfOpened, ReadFile } from "./protocol.ts";

/** In words for the person. */
export class NotOpened extends Error {
  override name = "NotOpened";
}
export class Locked extends NotOpened {
  override name = "Locked";
  readonly wrong: boolean;
  constructor(message: string, wrong: boolean) {
    super(message);
    this.wrong = wrong;
  }
}
/** The person stopped it. */
export class Stopped extends Error {
  override name = "Stopped";
}

const FAULT = "Something in this file could not be read.";

/** One worker with questions and answers. Any failure that is not an answer ends it. */
export class Reader<Job extends { kind: string }> {
  readonly #worker: Worker;
  readonly #waiting = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void; onDone?: (n: number) => void }
  >();
  #last = 0;
  #ended: Error | null = null;
  #clock: ReturnType<typeof setTimeout> | undefined;
  readonly #patience: number;

  /** `patience`: seconds without a sign of life. */
  constructor(worker: Worker, patience: number) {
    this.#worker = worker;
    this.#patience = patience * 1000;
    worker.onmessage = ({ data }: MessageEvent<Answer>) => this.#hear(data);
    worker.onerror = (event) => {
      event.preventDefault();
      this.#end(
        new NotOpened("The file could not be read. It may need more memory than there is."),
      );
    };
  }

  #hear(answer: Answer): void {
    this.#watch();
    const asked = this.#waiting.get(answer.id);
    if (!asked) return;
    if (!("ok" in answer)) {
      asked.onDone?.(answer.done);
      return;
    }
    this.#waiting.delete(answer.id);
    this.#watch();
    if (answer.ok) {
      asked.resolve(answer.value);
      return;
    }
    const message = answer.message ?? FAULT;
    asked.reject(
      answer.password ? new Locked(message, answer.password === "wrong") : new NotOpened(message),
    );
  }
  #watch(): void {
    clearTimeout(this.#clock);
    if (this.#waiting.size === 0) return;
    this.#clock = setTimeout(
      () => this.#end(new NotOpened("Reading this file took too long, so it was stopped.")),
      this.#patience,
    );
  }
  #end(error: Error): void {
    if (this.#ended) return;
    this.#ended = error;
    clearTimeout(this.#clock);
    this.#worker.terminate();
    for (const asked of this.#waiting.values()) asked.reject(error);
    this.#waiting.clear();
  }

  ask<T>(job: Job, onDone?: (n: number) => void): Promise<T> {
    if (this.#ended) return Promise.reject(this.#ended);
    const id = ++this.#last;
    return new Promise<T>((resolve, reject) => {
      this.#waiting.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        ...(onDone && { onDone }),
      });
      this.#watch();
      this.#worker.postMessage({ id, job });
    });
  }
  stop(): void {
    this.#end(new Stopped());
  }
}

export function readDesign(job: DesignJob): { done: Promise<ReadFile>; stop(): void } {
  const reader = new Reader<DesignJob>(
    new Worker(new URL("./design.worker.ts", import.meta.url), { type: "module" }),
    120,
  );
  return {
    done: reader.ask<ReadFile>(job).finally(() => reader.stop()),
    stop: () => reader.stop(),
  };
}

export interface OpenPdf extends PdfOpened {
  preview(page: number, side: number): Promise<Blob | null>;
  read(pages: number[], as: PdfAs, onDone: (n: number) => void): Promise<ReadFile>;
}
export class PdfReader {
  readonly #reader: Reader<PdfJob>;
  readonly #file: Blob;
  readonly #name: string;
  constructor(file: Blob, name: string) {
    this.#file = file;
    this.#name = name;
    this.#reader = new Reader<PdfJob>(
      new Worker(new URL("./pdf.worker.ts", import.meta.url), { type: "module" }),
      60,
    );
  }
  async open(password?: string): Promise<OpenPdf> {
    const reader = this.#reader;
    const opened = await reader.ask<PdfOpened>({
      kind: "open",
      file: this.#file,
      name: this.#name,
      password,
    });
    return {
      ...opened,
      preview: (page, side) => reader.ask({ kind: "preview", page, side }),
      read: (pages, as, onDone) => reader.ask({ kind: "read", pages, as }, onDone),
    };
  }
  stop(): void {
    this.#reader.stop();
  }
}
