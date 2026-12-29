/** Reads one SVG or Photoshop file. It is stopped from outside when it takes too long. */
import { openPhotoshop } from "@rune/import/psd";
import { openSvg } from "@rune/import/svg";
import { failed, ready } from "./answer.ts";
import type { Answer, DesignJob } from "./protocol.ts";

const SVG_BYTES = 24 * 1024 * 1024;

const tell = (answer: Answer) => self.postMessage(answer);

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: DesignJob }>) => {
  const { id, job } = data;
  try {
    const bytes = await job.file.arrayBuffer();
    const read =
      job.kind === "svg"
        ? openSvg(textOf(bytes), { name: job.name, maxBytes: SVG_BYTES })
        : openPhotoshop(new Uint8Array(bytes), { name: job.name });
    tell({ id, ok: true, value: await ready(read) });
  } catch (error) {
    const answer = failed(id, error);
    // The reason is of no use to the person, but it is to whoever looks at the console.
    if ("ok" in answer && !answer.ok && !answer.message) console.error(error);
    tell(answer);
  }
};

/** SVG is UTF-8 as a rule; older programs of Windows write two bytes a letter. */
function textOf(bytes: ArrayBuffer): string {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const coding = a === 0xff && b === 0xfe ? "utf-16le" : a === 0xfe && b === 0xff ? "utf-16be" : "";
  return new TextDecoder(coding || "utf-8").decode(bytes);
}
