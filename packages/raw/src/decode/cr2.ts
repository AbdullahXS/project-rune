/** Canon CR2: one lossless JPEG, cut into upright slices. */
import { type Bytes, checkSize, damaged } from "../bytes.ts";
import { colourOf, findCamera } from "../cameras.ts";
import { type ColourInfo, flatBlack, PART_LOST, quadBlack, type RawPhoto, RGGB } from "../photo.ts";
import type { Lists } from "../tiff.ts";
import { jpegHead, readJpeg } from "./ljpeg.ts";
import { makerNote } from "./maker.ts";
import { balanceOf, cameraInfo, maskedBlack, orientationOf, previewOf, within } from "./shared.ts";

/** Where the white balance is in Canon's colour data, by the length of the block. */
export function canonBalanceAt(length: number): number {
  if (length === 582) return 25;
  if (length === 653) return 34;
  if (length === 5120) return 71;
  if ([1816, 1820, 1824].includes(length)) return 71;
  if ([2024, 3656].includes(length)) return 85;
  if ([3973, 3778, 4528].includes(length)) return 105;
  return 63;
}

export function canonBalance(data: number[], length: number): ColourInfo["balance"] {
  const at = canonBalanceAt(length);
  const [r, g1, g2, b] = data.slice(at, at + 4) as [number, number, number, number];
  return b ? balanceOf(r, (g1 + g2) / 2, b) : null;
}

export function readCr2(file: Bytes, lists: Lists): RawPhoto {
  const { main, all } = lists;
  const raw = all.find((l) => l.has(50752)) ?? all[3];
  const at = raw?.num(273);
  if (!raw || !at) throw damaged();
  const end = Math.min(file.length, at + (raw.num(279) ?? file.length));
  const head = jpegHead(file.data, at, end);
  const maker = makerNote(file, lists)?.tags;
  const sensor = maker?.all(0xe0, 17) ?? [];
  const total = head.width * head.parts * head.height;
  let width = head.width * head.parts;
  let height = head.height;
  if (sensor[1] && sensor[2] && sensor[1] * sensor[2] === total) {
    [, width, height] = sensor as [number, number, number];
  }
  checkSize(width, height, 1, file.length);
  const [n = 0, wide = 0, last = 0] = raw.all(50752, 3);
  const sliced = n > 0 && n * wide + last === width;
  const samples = new Uint16Array(width * height);
  let k = 0;
  let row = 0;
  let slice = 0;
  let from = 0;
  let across = sliced ? wide : width;
  const complete = readJpeg(file.data, at, end, (_, line) => {
    for (let i = 0; i < line.length; ) {
      if (row >= height) {
        slice++;
        row = 0;
        from += across;
        across = slice < n ? wide : last;
        if (!sliced || slice > n) return;
      }
      const take = Math.min(across - k, line.length - i);
      const to = row * width + from + k;
      for (let j = 0; j < take; j++) samples[to + j] = line[i + j]!;
      i += take;
      k += take;
      if (k === across) {
        k = 0;
        row++;
      }
    }
  });
  const camera = cameraInfo(lists);
  const known = findCamera(camera.make, camera.model);
  const [left = 0, top = 0, right = 0, bottom = 0] = sensor.slice(5, 9);
  const active =
    right > left && bottom > top
      ? within(
          { x: left, y: top, width: right - left + 1, height: bottom - top + 1 },
          width,
          height,
        )
      : { x: 0, y: 0, width, height };
  // The left edge is covered, so it shows what the sensor says in the dark.
  const dark = maskedBlack(samples, width, {
    x: 4,
    y: active.y,
    width: active.x - 12,
    height: active.y + active.height - active.y,
  });
  const data = maker?.get(0x4001);
  const balance = data ? canonBalance(maker?.all(0x4001, 400) ?? [], data.count) : null;
  return {
    width,
    height,
    samples,
    planes: 1,
    mosaic: RGGB("RGGB"),
    active,
    black: dark ? quadBlack(dark) : flatBlack(known?.black ?? 0),
    white: known?.white || 2 ** head.bits - 1,
    camera,
    colour: colourOf(camera.make, camera.model, balance),
    orientation: orientationOf(main),
    baseline: 0,
    lens: null,
    preview: previewOf(file, all),
    notes: complete ? [] : [PART_LOST],
  };
}
