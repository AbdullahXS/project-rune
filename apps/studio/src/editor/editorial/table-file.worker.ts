/** Reads an Excel file away from the interface: a hostile or huge one cannot stop the app. */
import { readSheet, type SheetJob } from "./table-file.ts";

self.onmessage = (event: MessageEvent<SheetJob>) => {
  try {
    self.postMessage({ result: readSheet(event.data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
