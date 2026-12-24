/** Encoding away from the main thread. One job, one worker; cancelling ends the worker. */
import { type Job, run } from "./encode.ts";

self.onmessage = (event: MessageEvent<Job>) => {
  try {
    const bytes = run(event.data);
    (self as unknown as Worker).postMessage({ bytes }, [bytes.buffer]);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
