/** Whether a photo says where it was taken. Only the beginning of the file is read. */

/** A camera writes its notes before the picture, and a JPEG's take 64 KB at most. */
const HEAD = 192 * 1024;
const GPS_LIST = 0x8825;
const LATITUDE = 2;
const LONGITUDE = 4;

/** True only when a place was found; false can also mean that it was not looked for. */
export async function hasPlace(file: Blob): Promise<boolean> {
  try {
    const head = new DataView(await file.slice(0, HEAD).arrayBuffer());
    const at = notesAt(head);
    return at !== null && placeIn(head, at);
  } catch {
    // Damaged notes point outside the file.
    return false;
  }
}

/** Where the camera's notes begin, in a JPEG or a PNG. */
function notesAt(view: DataView): number | null {
  if (view.getUint16(0) === 0xffd8) {
    for (let at = 2; view.getUint8(at) === 0xff; at += 2 + view.getUint16(at + 2)) {
      const marker = view.getUint8(at + 1);
      // The picture itself begins.
      if (marker === 0xda) return null;
      if (marker === 0xe1 && view.getUint32(at + 4) === 0x45786966) return at + 10;
    }
    return null;
  }
  if (view.getUint32(0) === 0x89504e47) {
    for (let at = 8; ; at += 12 + view.getUint32(at)) {
      const type = view.getUint32(at + 4);
      if (type === 0x65584966) return at + 8;
      if (type === 0x49444154) return null;
    }
  }
  return null;
}

function placeIn(view: DataView, start: number): boolean {
  const little = view.getUint16(start) === 0x4949;
  /** The value of each entry in a list, by its tag. */
  const list = (at: number) => {
    const count = view.getUint16(start + at, little);
    const out = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const p = start + at + 2 + i * 12;
      out.set(view.getUint16(p, little), view.getUint32(p + 8, little));
    }
    return out;
  };
  const gps = list(view.getUint32(start + 4, little)).get(GPS_LIST);
  if (!gps) return false;
  // Without a signal cameras write the list, but no place in it.
  const found = list(gps);
  return found.has(LATITUDE) && found.has(LONGITUDE);
}
