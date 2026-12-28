/** When each word was said, from where the model looked while writing it. */

/**
 * The best way through a table of tokens (rows) and moments (columns) that never goes back in
 * either (dynamic time warping). Returns the column where each row begins.
 */
export function warp(table: Float32Array, rows: number, columns: number): Int32Array {
  const cost = new Float32Array((rows + 1) * (columns + 1)).fill(Number.POSITIVE_INFINITY);
  const step = new Uint8Array((rows + 1) * (columns + 1));
  const w = columns + 1;
  cost[0] = 0;
  for (let i = 1; i <= rows; i++) {
    for (let j = 1; j <= columns; j++) {
      const both = cost[(i - 1) * w + j - 1] as number;
      const row = cost[(i - 1) * w + j] as number;
      const column = cost[i * w + j - 1] as number;
      const [least, kind] =
        both < row && both < column ? [both, 0] : row < column ? [row, 1] : [column, 2];
      cost[i * w + j] = least - (table[(i - 1) * columns + j - 1] as number);
      step[i * w + j] = kind;
    }
  }
  const begins = new Int32Array(rows);
  for (let i = rows, j = columns; i > 0 && j > 0; ) {
    begins[i - 1] = j - 1;
    const kind = step[i * w + j];
    if (kind !== 2) i--;
    if (kind !== 1) j--;
  }
  return begins;
}

/** One row per token and head, cut to `columns`, made comparable and averaged over the heads. */
export function attention(rows: readonly Float32Array[][], columns: number): Float32Array {
  const table = new Float32Array(rows.length * columns);
  const heads = rows[0]?.length ?? 0;
  const seven = new Float32Array(7);
  for (let h = 0; h < heads; h++) {
    const part = new Float32Array(rows.length * columns);
    for (const [r, row] of rows.entries()) {
      const values = row[h] as Float32Array;
      for (let c = 0; c < columns; c++) {
        // The middle of seven: single peaks would pull words out of place.
        for (let k = 0; k < 7; k++) {
          seven[k] = values[Math.max(0, Math.min(columns - 1, c + k - 3))] as number;
        }
        seven.sort();
        part[r * columns + c] = seven[3] as number;
      }
    }
    for (let c = 0; c < columns; c++) {
      let sum = 0;
      let squares = 0;
      for (let r = 0; r < rows.length; r++) {
        const v = part[r * columns + c] as number;
        sum += v;
        squares += v * v;
      }
      const mean = sum / rows.length;
      const spread = Math.sqrt(Math.max(0, squares / rows.length - mean * mean)) + 1e-8;
      for (let r = 0; r < rows.length; r++) {
        table[r * columns + c]! += ((part[r * columns + c] as number) - mean) / spread / heads;
      }
    }
  }
  return table;
}
