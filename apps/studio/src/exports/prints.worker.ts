import { type Prints, printsHere } from "./prints.ts";

self.onmessage = ({ data }: MessageEvent<{ file: Blob; unzip: boolean }>) => {
  const answer = (prints: Prints | null) => self.postMessage(prints);
  printsHere(data.file, data.unzip).then(answer, () => answer(null));
};
