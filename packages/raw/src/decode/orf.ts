/** Olympus and OM System ORF. */
import { type Bytes, checkSize, damaged } from "../bytes.ts";
import { colourOf, findCamera } from "../cameras.ts";
import { flatBlack, PART_LOST, quadBlack, type RawPhoto, RGGB } from "../photo.ts";
import { type Lists, readTags, type Tags } from "../tiff.ts";
import { Bits } from "./bits.ts";
import { makerNote } from "./maker.ts";
import { plainSensor } from "./plain.ts";
import { balanceOf, cameraInfo, isPicture, orientationOf, previewOf, within } from "./shared.ts";

/** Each pixel is told from its neighbours of the same colour, with as many bits as were needed before. */
function unpack(b: Uint8Array, at: number, end: number, width: number, height: number) {
  const samples = new Uint16Array(width * height);
  const bits = new Bits(b, at + 7, end);
  const carry = [new Int32Array(3), new Int32Array(3)] as const;
  for (let y = 0; y < height; y++) {
    carry[0].fill(0);
    carry[1].fill(0);
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const c = carry[x & 1]!;
      const more = c[2]! < 3 ? 2 : 0;
      let n = 2 + more;
      while ((c[0]! & 0xffff) >> (n + more)) n++;
      const head = bits.take(3);
      const low = head & 3;
      const sign = head & 4 ? -1 : 0;
      const next = bits.peek(12);
      let high = 0;
      if (next === 0) {
        bits.skip(12);
        high = bits.take(Math.max(0, 16 - n)) >> 1;
      } else {
        high = Math.clz32(next) - 20;
        bits.skip(high + 1);
      }
      c[0] = (high << n) | bits.take(n);
      const diff = (c[0]! ^ sign) + c[1]!;
      c[1] = (diff * 3 + c[1]!) >> 5;
      c[2] = c[0]! > 16 ? 0 : c[2]! + 1;
      const i = row + x;
      let guess = 0;
      if (y < 2) guess = x < 2 ? 0 : samples[i - 2]!;
      else if (x < 2) guess = samples[i - 2 * width]!;
      else {
        const w = samples[i - 2]!;
        const up = samples[i - 2 * width]!;
        const corner = samples[i - 2 * width - 2]!;
        const dw = Math.abs(w - corner);
        const du = Math.abs(up - corner);
        if ((w < corner && corner < up) || (up < corner && corner < w)) {
          guess = dw > 32 || du > 32 ? w + up - corner : (w + up) >> 1;
        } else guess = dw > du ? w : up;
      }
      samples[i] = guess + ((diff << 2) | low);
    }
    if (bits.over) return { samples, complete: false };
  }
  return { samples, complete: true };
}

export function readOrf(file: Bytes, lists: Lists): RawPhoto {
  const { main, all } = lists;
  const width = main.num(256) ?? 0;
  const height = main.num(257) ?? 0;
  checkSize(width, height, 1, file.length);
  const strips = main.all(273, 100000);
  const bytes = main.all(279, 100000).reduce((a, v) => a + v, 0);
  const at = strips[0];
  if (!at) throw damaged();
  const count = width * height;
  let samples: Uint16Array;
  let complete = true;
  if (bytes >= count * 2)
    samples = plainSensor(file.data, at, width, height, 16, "word", file.little);
  else if (bytes >= count * 1.5)
    samples = plainSensor(file.data, at, width, height, 12, "low", true);
  else {
    ({ samples, complete } = unpack(
      file.data,
      at,
      Math.min(file.length, at + bytes),
      width,
      height,
    ));
  }
  const maker = makerNote(file, lists);
  let work: Tags | null = null;
  const inner = maker?.tags.get(0x2040);
  if (maker && inner) {
    try {
      file.little = inner.little;
      const where = inner.type === 7 ? inner.at : file.u32(inner.at) + maker.base;
      work = readTags(file, where, maker.base).tags;
    } catch {
      // Without it, colours are balanced from the picture.
    } finally {
      file.little = main.get(256)?.little ?? file.little;
    }
  }
  let preview = previewOf(file, all);
  try {
    const list = maker?.tags.num(0x2020);
    if (!preview && maker && list) {
      file.little = maker.tags.get(0x2020)!.little;
      const { tags } = readTags(file, list + maker.base, maker.base);
      const jpeg = (tags.num(0x101) ?? 0) + maker.base;
      const size = tags.num(0x102) ?? 0;
      if (isPicture(file.data, jpeg, size)) preview = { at: jpeg, bytes: size };
    }
  } catch {
    // The picture does not need it.
  } finally {
    file.little = main.get(256)?.little ?? file.little;
  }
  const wb = work?.all(0x100, 2) ?? [];
  const dark = work?.all(0x600, 4) ?? [];
  const [cx, cy, cw, ch] = [0x612, 0x613, 0x614, 0x615].map((t) => work?.num(t) ?? 0) as [
    number,
    number,
    number,
    number,
  ];
  const camera = cameraInfo(lists);
  const known = findCamera(camera.make, camera.model);
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic: RGGB("RGGB"),
    active:
      cw > width / 2 && ch > height / 2
        ? within({ x: cx, y: cy, width: cw, height: ch }, width, height)
        : { x: 0, y: 0, width, height },
    black: dark.length === 4 ? quadBlack(dark) : flatBlack(known?.black || 256),
    white: known?.white || 4095,
    camera,
    colour: colourOf(
      camera.make,
      camera.model,
      wb.length === 2 ? balanceOf(wb[0]!, 256, wb[1]!) : null,
    ),
    orientation: orientationOf(main),
    baseline: 0,
    lens: null,
    preview,
    notes: complete ? [] : [PART_LOST],
  };
}
