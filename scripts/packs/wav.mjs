/**
 * Recordings for sample libraries keep their natural level, and some can hardly be heard. This
 * brings a WAV file to one peak level, cuts the silence around it, and writes 16 bits.
 */
const PEAK = 0.89;
/** Below this share of the peak a sound counts as silence. */
const SILENCE = 0.001;
/** Raised further than this, the noise of a 16-bit recording is heard. */
const MOST = 12;

export function level(bytes) {
  const text = (at, n) => bytes.toString("latin1", at, at + n);
  if (text(0, 4) !== "RIFF" || text(8, 4) !== "WAVE") throw new Error("not a WAV file");
  let format;
  let data;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = bytes.readUInt32LE(at + 4);
    const body = bytes.subarray(at + 8, at + 8 + size);
    if (text(at, 4) === "fmt ") format = body;
    if (text(at, 4) === "data") data = body;
    at += 8 + size + (size % 2);
  }
  if (!format || !data) throw new Error("a WAV file without sound");
  const code = format.readUInt16LE(0);
  const channels = format.readUInt16LE(2);
  const rate = format.readUInt32LE(4);
  const bits = format.readUInt16LE(14);
  if (![1, 0xfffe].includes(code) || ![16, 24].includes(bits))
    throw new Error(`a WAV file of kind ${code}, ${bits} bits`);
  const width = bits / 8;
  const frames = Math.floor(data.length / width / channels);
  const at = (n) => data.readIntLE(n * width, width) / 2 ** (bits - 1);
  let peak = 0;
  for (let n = 0; n < frames * channels; n++) peak = Math.max(peak, Math.abs(at(n)));
  const gain = PEAK / peak;
  if (bits === 16 && gain > MOST) throw new Error("recorded too quietly");
  const loud = (frame) => {
    for (let c = 0; c < channels; c++)
      if (Math.abs(at(frame * channels + c)) > peak * SILENCE) return true;
    return false;
  };
  let first = 0;
  let last = frames - 1;
  while (first < last && !loud(first)) first++;
  while (last > first && !loud(last)) last--;
  // A little more, so that nothing begins or ends with a click.
  const spare = Math.round(rate / 100);
  first = Math.max(0, first - spare);
  last = Math.min(frames - 1, last + spare);

  const count = (last - first + 1) * channels;
  const out = Buffer.alloc(44 + count * 2);
  out.write("RIFF", 0, "latin1");
  out.writeUInt32LE(36 + count * 2, 4);
  out.write("WAVEfmt ", 8, "latin1");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * channels * 2, 28);
  out.writeUInt16LE(channels * 2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "latin1");
  out.writeUInt32LE(count * 2, 40);
  for (let n = 0; n < count; n++)
    out.writeInt16LE(Math.round(at(first * channels + n) * gain * 32767), 44 + n * 2);
  return out;
}
