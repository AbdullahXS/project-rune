/** Writes one film into the browser's own files, in place: no copy at the end, and no memory. */

export type FileTask =
  | { id: number; do: "open"; name: string }
  | { id: number; do: "write"; data: Uint8Array; position: number }
  | { id: number; do: "restart" | "finish" | "discard" };
export interface FileReply {
  id: number;
  error?: { name: string; message: string };
}

/** Where unfinished and just finished films lie. */
export const FOLDER = "films";

interface SyncHandle {
  write(data: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
  close(): void;
}

let handle: SyncHandle | null = null;
let name = "";

const folder = async () =>
  (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });

async function run(task: FileTask): Promise<void> {
  if (task.do === "open") {
    name = task.name;
    const file = await (await folder()).getFileHandle(name, { create: true });
    handle = await (
      file as unknown as { createSyncAccessHandle(): Promise<SyncHandle> }
    ).createSyncAccessHandle();
    handle.truncate(0);
    return;
  }
  if (!handle) throw new Error("The file is not open");
  if (task.do === "write") {
    for (let done = 0; done < task.data.length; ) {
      const wrote = handle.write(task.data.subarray(done), { at: task.position + done });
      if (!wrote) throw new DOMException("The file did not take more", "QuotaExceededError");
      done += wrote;
    }
  } else if (task.do === "restart") handle.truncate(0);
  else {
    if (task.do === "finish") handle.flush();
    handle.close();
    handle = null;
    if (task.do === "discard") await (await folder()).removeEntry(name);
  }
}

let last: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<FileTask>) => {
  last = last.then(async () => {
    const reply: FileReply = { id: data.id };
    try {
      await run(data);
    } catch (error) {
      const { name: kind = "Error", message = String(error) } = error as Error;
      reply.error = { name: kind, message };
    }
    self.postMessage(reply);
  });
};
