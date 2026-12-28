/** Passes the microphone's samples on as they come, with the time of the first of each piece. */
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, make: typeof AudioWorkletProcessor): void;

export interface RecorderPiece {
  time: number;
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
}
const PIECE = 2048;

registerProcessor(
  "rune-recorder",
  class extends AudioWorkletProcessor {
    private left = new Float32Array(PIECE);
    private right = new Float32Array(PIECE);
    private filled = 0;
    private time = 0;

    process([input]: Float32Array[][]): boolean {
      const [left, right = left] = input ?? [];
      if (!left || !right) return true;
      if (this.filled === 0) this.time = currentTime;
      this.left.set(left, this.filled);
      this.right.set(right, this.filled);
      this.filled += left.length;
      if (this.filled >= PIECE) {
        const piece = { time: this.time, left: this.left, right: this.right };
        this.port.postMessage(piece, [piece.left.buffer, piece.right.buffer]);
        this.left = new Float32Array(PIECE);
        this.right = new Float32Array(PIECE);
        this.filled = 0;
      }
      return true;
    }
  },
);
