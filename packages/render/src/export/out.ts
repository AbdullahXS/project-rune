/** Films go to their file piece by piece while they are made, so their length costs no memory. */

/** Where a file goes. Whoever gives it also closes it, or throws it away when an export fails. */
export interface FileOut {
  /**
   * Pieces come one after another from the start of the file. A few bytes near its beginning are
   * known only at the end and are written over then.
   */
  write(data: Uint8Array, position: number): Promise<void>;
  /** Forgets what was written: the file begins again, and may become shorter. */
  restart(): Promise<void>;
}

/** Bytes at the start kept as they are; what comes after may be moved to disk by the browser. */
const HEAD = 32 * 1024 ** 2;

/** For a browser that has nowhere else to put it. */
export class MemoryOut implements FileOut {
  private parts: { at: number; data: Uint8Array | Blob; size: number }[] = [];
  size = 0;

  async write(data: Uint8Array, position: number): Promise<void> {
    if (position > this.size) await this.write(new Uint8Array(position - this.size), this.size);
    const end = position + data.length;
    for (const part of this.parts) {
      const from = Math.max(position, part.at);
      const to = Math.min(end, part.at + part.size);
      if (from >= to) continue;
      if (part.data instanceof Blob) part.data = new Uint8Array(await part.data.arrayBuffer());
      part.data.set(data.subarray(from - position, to - position), from - part.at);
    }
    if (end <= this.size) return;
    const rest = data.slice(Math.max(0, this.size - position));
    const kept = this.size < HEAD ? rest : new Blob([rest]);
    this.parts.push({ at: this.size, data: kept, size: rest.length });
    this.size = end;
  }

  async restart(): Promise<void> {
    this.parts = [];
    this.size = 0;
  }

  blob(type: string): Blob {
    return new Blob(
      this.parts.map((p) => p.data as BlobPart),
      { type },
    );
  }
}

/** Makes a whole file in memory with what writes one piece by piece. */
export async function inMemory(make: (out: FileOut) => Promise<string>): Promise<Blob> {
  const out = new MemoryOut();
  const type = await make(out);
  return out.blob(type);
}

/** A `FileOut` for writers that only go forwards, and the first error it met, as it was thrown. */
export class Writer {
  failure: { error: unknown } | null = null;
  at = 0;
  private readonly out: FileOut;
  constructor(out: FileOut) {
    this.out = out;
  }

  async write(data: Uint8Array, position = this.at): Promise<void> {
    if (this.failure) throw this.failure.error;
    try {
      await this.out.write(data, position);
      this.at = Math.max(this.at, position + data.length);
    } catch (error) {
      this.failure ??= { error };
      throw error;
    }
  }

  /** The shape the video writer wants. It waits for the disk. */
  stream(): WritableStream<{ data: Uint8Array; position: number }> {
    return new WritableStream({ write: ({ data, position }) => this.write(data, position) });
  }
}
