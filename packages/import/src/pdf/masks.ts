/**
 * Masks for the drawing of PDF pages where there is no page to hold SVG filters. A filter is a name;
 * a canvas that was taught them turns the tones of the next picture drawn into opacity.
 */
import type { Paper } from "./index.ts";

interface Mask {
  kind: "alpha" | "light";
  table: ArrayLike<number> | undefined;
}

export class MaskFilters {
  private readonly known = new Map<string, Mask>();
  private readonly names = { alpha: new Map<unknown, string>(), light: new Map<unknown, string>() };

  name(kind: Mask["kind"], table?: ArrayLike<number> | null): string {
    const names = this.names[kind];
    let name = names.get(table);
    if (!name) {
      name = `rune-mask-${this.known.size}`;
      names.set(table, name);
      this.known.set(name, { kind, table: table ?? undefined });
    }
    return name;
  }

  teach(ctx: CanvasRenderingContext2D, paper: Paper): void {
    let mask: Mask | undefined;
    const draw = ctx.drawImage.bind(ctx) as (...args: unknown[]) => void;
    Object.defineProperty(ctx, "filter", {
      configurable: true,
      get: () => "none",
      set: (value: unknown) => {
        mask = this.known.get(String(value));
      },
    });
    ctx.drawImage = ((...args: unknown[]) => {
      const now = mask;
      mask = undefined;
      if (!now || args.length !== 9) return draw(...args);
      const [from, sx, sy, w, h, dx, dy] = args as [CanvasImageSource, ...number[]];
      const [width, height] = [Math.ceil(w as number), Math.ceil(h as number)];
      if (!(width > 0 && height > 0)) return;
      const made = paper.create(width, height);
      const pen = made.context as CanvasRenderingContext2D;
      pen.drawImage(from, -(sx as number), -(sy as number));
      const image = pen.getImageData(0, 0, width, height);
      const { data } = image;
      for (let i = 0; i < data.length; i += 4) {
        const v =
          now.kind === "alpha"
            ? (data[i + 3] as number)
            : 0.3 * (data[i] as number) +
              0.59 * (data[i + 1] as number) +
              0.11 * (data[i + 2] as number);
        data[i + 3] = now.table ? Number(now.table[Math.round(v)] ?? v) : v;
      }
      pen.putImageData(image, 0, 0);
      draw(made.canvas, dx, dy);
    }) as typeof ctx.drawImage;
  }
}
