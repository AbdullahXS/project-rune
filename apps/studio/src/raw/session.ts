/** One open RAW file, in a worker of its own. */
import type { OutputSpace, Settings } from "@rune/raw";
import type {
  FromRaw,
  Proof,
  RawFacts,
  RawPixels,
  SavedFile,
  SaveFormat,
  ToRaw,
} from "./protocol.ts";

type Ask<T> = T extends { id: number } ? Omit<T, "id"> : never;
interface Waiting {
  done(value: unknown): void;
  fail(error: Error): void;
  progress?: ((share: number) => void) | undefined;
}

export interface SaveOptions {
  format: SaveFormat;
  space: OutputSpace;
  size: number | "half" | "full";
  quality?: number;
  signal?: AbortSignal;
  onProgress?: (share: number) => void;
}

export class RawSession {
  private readonly worker: Worker;
  private readonly waiting = new Map<number, Waiting>();
  private last = 0;

  private constructor() {
    this.worker = new Worker(new URL("./raw.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = ({ data }: MessageEvent<FromRaw>) => {
      const job = this.waiting.get(data.id);
      if ("progress" in data) {
        job?.progress?.(data.progress);
        return;
      }
      this.waiting.delete(data.id);
      if ("error" in data) job?.fail(new Error(data.error));
      else job?.done(data.done);
    };
    // Most likely the memory ran out.
    this.worker.onerror = () => this.end("This photo needs more memory than there is.");
  }

  /** Fails with a message for people. The caller closes the session. */
  static async open(file: Blob): Promise<{ session: RawSession; facts: RawFacts }> {
    const session = new RawSession();
    try {
      return { session, facts: (await session.ask({ kind: "open", file })) as RawFacts };
    } catch (error) {
      session.close();
      throw error;
    }
  }

  private ask(job: Ask<ToRaw>, signal?: AbortSignal, progress?: Waiting["progress"]) {
    const id = ++this.last;
    return new Promise<unknown>((done, fail) => {
      this.waiting.set(id, { done, fail, progress });
      signal?.addEventListener("abort", () => this.worker.postMessage({ kind: "stop", id }));
      this.worker.postMessage({ ...job, id });
    });
  }
  preview(
    settings: Settings,
    side: number,
    space: OutputSpace,
    proof: Proof | null = null,
  ): Promise<RawPixels> {
    return this.ask({ kind: "preview", settings, side, space, proof }) as Promise<RawPixels>;
  }
  part(
    settings: Settings,
    rect: { x: number; y: number; width: number; height: number },
    space: OutputSpace,
    proof: Proof | null = null,
    signal?: AbortSignal,
  ): Promise<RawPixels> {
    return this.ask(
      { kind: "part", settings, space, proof, ...rect },
      signal,
    ) as Promise<RawPixels>;
  }
  auto(): Promise<Pick<Settings, "exposure" | "highlights" | "shadows">> {
    return this.ask({ kind: "auto" }) as Promise<
      Pick<Settings, "exposure" | "highlights" | "shadows">
    >;
  }
  greyAt(u: number, v: number): Promise<{ kelvin: number; tint: number } | null> {
    return this.ask({ kind: "grey", u, v }) as Promise<{ kelvin: number; tint: number } | null>;
  }
  save(settings: Settings, options: SaveOptions): Promise<SavedFile> {
    const { format, space, size, quality = 0.92, signal, onProgress } = options;
    const job = { kind: "save", settings, format, space, size, quality } as const;
    return this.ask(job, signal, onProgress) as Promise<SavedFile>;
  }
  private end(message: string): void {
    this.worker.terminate();
    for (const job of this.waiting.values()) job.fail(new Error(message));
    this.waiting.clear();
  }
  close(): void {
    this.end("Stopped");
  }
}
