/** Decodes a picture aside and answers with its fit in a frame and its hash. */
import { type ReadJob, readPicture } from "./read.ts";

self.onmessage = async (e: MessageEvent<ReadJob>) => {
  self.postMessage(await readPicture(e.data));
};
