import type { Page } from "@playwright/test";

/**
 * Share of pixels that visibly differ between two PNGs, and the mean channel difference.
 * `strays`: share that is not found in the other one within a pixel either. A browser puts the
 * lines of a text on whole pixels, and shapes where they are.
 */
export function difference(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(
    async ([x, y]) => {
      const load = async (data: string) =>
        createImageBitmap(
          new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" }),
        );
      const [one, two] = await Promise.all([load(x!), load(y!)]);
      const pixels = (image: ImageBitmap) => {
        const c = new OffscreenCanvas(one.width, one.height);
        const ctx = c.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, one.width, one.height).data;
      };
      const p = pixels(one);
      const q = pixels(two);
      let differing = 0;
      let total = 0;
      for (let i = 0; i < p.length; i += 4) {
        const d = [0, 1, 2].map((k) => Math.abs(p[i + k]! - q[i + k]!));
        total += d[0]! + d[1]! + d[2]!;
        if (Math.max(...d) > 32) differing++;
      }
      const { width } = one;
      const stray = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
        let count = 0;
        for (let i = 0; i < a.length; i += 4) {
          if ([0, 1, 2].every((k) => Math.abs(a[i + k]! - b[i + k]!) <= 32)) continue;
          const x = (i / 4) % width;
          const y = Math.floor(i / 4 / width);
          if (x < 1 || y < 1 || x > width - 2 || y > one.height - 2) continue;
          const near = [-1, 0, 1].flatMap((r) => [-1, 0, 1].map((c) => i + (r * width + c) * 4));
          const out = [0, 1, 2].some((k) => {
            const values = near.map((at) => b[at + k]!);
            return a[i + k]! < Math.min(...values) - 32 || a[i + k]! > Math.max(...values) + 32;
          });
          if (out) count++;
        }
        return count / (a.length / 4);
      };
      return {
        strays: Math.max(stray(p, q), stray(q, p)),
        sizes: [one.width, one.height, two.width, two.height],
        differing: differing / (p.length / 4),
        mean: total / (p.length / 4) / 3,
      };
    },
    [a.toString("base64"), b.toString("base64")] as const,
  );
}
