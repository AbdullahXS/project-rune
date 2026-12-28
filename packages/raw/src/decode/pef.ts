/** Pentax PEF. */
import { type Bytes, checkSize, damaged, RawError } from "../bytes.ts";
import { colourOf, findCamera } from "../cameras.ts";
import { flatBlack, PART_LOST, quadBlack, type RawPhoto, RGGB } from "../photo.ts";
import type { Lists } from "../tiff.ts";
import { Bits, Huffman } from "./bits.ts";
import { makerNote } from "./maker.ts";
import { plainSensor } from "./plain.ts";
import { balanceOf, cameraInfo, orientationOf, previewOf } from "./shared.ts";

/** The codes are in the maker note: a start in 12 bits and a length for each size. */
function codes(file: Bytes, at: number, little: boolean): Huffman {
  const n = (file.u16(at, little) + 12) & 15;
  const starts = Array.from({ length: n }, (_, i) => file.u16(at + 14 + i * 2, little));
  const lengths = Array.from({ length: n }, (_, i) => file.u8(at + 14 + n * 2 + i));
  const order = starts.map((_, i) => i).sort((a, b) => starts[a]! - starts[b]!);
  const counts = new Uint8Array(16);
  let last = 0;
  for (const i of order) {
    const length = lengths[i]!;
    if (length < last || length < 1 || length > 12) throw damaged();
    counts[length - 1] = counts[length - 1]! + 1;
    last = length;
  }
  return new Huffman(counts, order);
}

export function readPef(file: Bytes, lists: Lists): RawPhoto {
  const { main, all } = lists;
  const width = main.num(256) ?? 0;
  const height = main.num(257) ?? 0;
  const depth = main.num(258) ?? 12;
  checkSize(width, height, 1, file.length);
  const at = main.num(273) ?? 0;
  const end = Math.min(file.length, at + (main.num(279) ?? file.length));
  const maker = makerNote(file, lists)?.tags;
  let samples: Uint16Array;
  let complete = true;
  if (main.num(259) === 65535) {
    const table = maker?.get(0x220);
    if (!table) throw new RawError("This PEF is packed in a way Rune cannot read.");
    const code = codes(file, table.at, table.little);
    samples = new Uint16Array(width * height);
    const bits = new Bits(file.data, at, end);
    const up = [new Int32Array(2), new Int32Array(2)] as const;
    for (let y = 0; y < height; y++) {
      const above = up[y & 1]!;
      const row = y * width;
      let a = 0;
      let b = 0;
      for (let x = 0; x + 1 < width; x += 2) {
        if (x === 0) {
          a = above[0] = above[0]! + code.difference(bits);
          b = above[1] = above[1]! + code.difference(bits);
        } else {
          a += code.difference(bits);
          b += code.difference(bits);
        }
        samples[row + x] = a;
        samples[row + x + 1] = b;
      }
      if (bits.over) {
        complete = false;
        break;
      }
    }
  } else if (end - at >= width * height * 2) {
    samples = plainSensor(file.data, at, width, height, 16, "word", file.little);
  } else samples = plainSensor(file.data, at, width, height, 12, "high", file.little);

  const wb = maker?.all(0x201, 4) ?? [];
  const dark = maker?.all(0x200, 4) ?? [];
  const camera = cameraInfo(lists);
  const known = findCamera(camera.make, camera.model);
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic: RGGB("RGGB"),
    active: { x: 0, y: 0, width, height },
    black: dark.length === 4 ? quadBlack(dark) : flatBlack(known?.black ?? 0),
    white: known?.white || 2 ** depth - 1,
    camera,
    colour: colourOf(
      camera.make,
      camera.model,
      wb.length === 4 ? balanceOf(wb[0]!, (wb[1]! + wb[2]!) / 2, wb[3]!) : null,
    ),
    orientation: orientationOf(main),
    baseline: 0,
    lens: null,
    preview: previewOf(file, all),
    notes: complete ? [] : [PART_LOST],
  };
}
