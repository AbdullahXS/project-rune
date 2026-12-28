/** A look that turns colours round and bends them, as a .cube file of 9 a side. */
export const swirl = (r: number, g: number, b: number): [number, number, number] => [
  g ** 1.5,
  0.1 + 0.8 * b,
  r * (0.4 + 0.6 * g),
];
export function swirlCube(): string {
  const lines = ["LUT_3D_SIZE 9"];
  for (let b = 0; b < 9; b++) {
    for (let g = 0; g < 9; g++) {
      for (let r = 0; r < 9; r++) {
        lines.push(
          swirl(r / 8, g / 8, b / 8)
            .map((v) => v.toFixed(6))
            .join(" "),
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
}
