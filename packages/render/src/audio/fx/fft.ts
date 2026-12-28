/** Fourier transform of a power of two, in place on separate real and imaginary parts. */
export class Fft {
  readonly size: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly swap: Uint32Array;

  constructor(size: number) {
    this.size = size;
    this.cos = new Float64Array(size / 2);
    this.sin = new Float64Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / size);
    }
    this.swap = new Uint32Array(size);
    const bits = Math.log2(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.swap[i] = r;
    }
  }

  /** The inverse is the same with the two parts exchanged, divided by the size. */
  run(re: Float64Array, im: Float64Array): void {
    const { size, cos, sin, swap } = this;
    for (let i = 0; i < size; i++) {
      const j = swap[i] as number;
      if (j <= i) continue;
      const [a, b] = [re[i] as number, im[i] as number];
      re[i] = re[j] as number;
      im[i] = im[j] as number;
      re[j] = a;
      im[j] = b;
    }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let at = 0; at < size; at += 2 * half) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const i = at + k;
          const j = i + half;
          const c = cos[t] as number;
          const s = sin[t] as number;
          const x = re[j] as number;
          const y = im[j] as number;
          const u = x * c - y * s;
          const v = x * s + y * c;
          re[j] = (re[i] as number) - u;
          im[j] = (im[i] as number) - v;
          re[i] = (re[i] as number) + u;
          im[i] = (im[i] as number) + v;
        }
      }
    }
  }
}
