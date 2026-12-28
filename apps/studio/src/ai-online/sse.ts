/** Reads a stream of server-sent events, however the pieces are cut. */

export interface ServerEvent {
  event: string;
  data: string;
}

export class EventReader {
  private readonly decoder = new TextDecoder();
  private buffer = "";
  private event = "";
  private data: string[] = [];
  private size = 0;
  private started = false;
  private readonly longest: number;

  /** `longest` bounds one line and one event, in characters. */
  constructor(longest = 1_000_000) {
    this.longest = longest;
  }

  push(bytes: Uint8Array): ServerEvent[] {
    return this.take(this.decoder.decode(bytes, { stream: true }));
  }

  /** The rest, also without the empty line that should end the last event. */
  end(): ServerEvent[] {
    const out = this.take(this.decoder.decode());
    if (this.buffer) out.push(...this.take("\n"));
    this.close(out);
    return out;
  }

  private take(chunk: string): ServerEvent[] {
    const out: ServerEvent[] = [];
    let text = this.buffer + chunk;
    if (!this.started && text) {
      this.started = true;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    }
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c !== 10 && c !== 13) continue;
      // A return at the very end may be the first half of a line end that is still coming.
      if (c === 13 && i + 1 === text.length) break;
      this.line(text.slice(start, i), out);
      if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
      start = i + 1;
    }
    this.buffer = text.slice(start);
    if (this.buffer.length > this.longest) throw new Error("A line of the answer is too long");
    return out;
  }

  private line(line: string, out: ServerEvent[]) {
    if (line === "") return this.close(out);
    if (line.startsWith(":")) return;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
    if (field === "event") this.event = value;
    else if (field === "data") {
      this.size += value.length + 1;
      if (this.size > this.longest) throw new Error("A part of the answer is too long");
      this.data.push(value);
    }
  }

  private close(out: ServerEvent[]) {
    if (this.data.length > 0) out.push({ event: this.event, data: this.data.join("\n") });
    this.event = "";
    this.data = [];
    this.size = 0;
  }
}
