/** The upload queue of the library: two at a time, each with its own progress, error and retry. */
import type { ResourceCreated, ResourceUploadFields } from "../../api/endpoints.ts";
import type { ApiResult } from "../../api/errors.ts";
import { errorMessage } from "../../api/messages.ts";
import type { UploadOptions } from "../../api/upload.ts";

export type UploadStatus = "waiting" | "sending" | "done" | "failed" | "cancelled";

export interface Upload {
  id: number;
  file: File;
  fields: ResourceUploadFields;
  status: UploadStatus;
  progress: number;
  message?: string;
  /** Set when the library already held identical bytes. */
  duplicate?: boolean;
}

export type SendResource = (
  file: File,
  fields: ResourceUploadFields,
  options: UploadOptions,
) => Promise<ApiResult<ResourceCreated>>;

export interface UploadQueue {
  items(): readonly Upload[];
  subscribe(listener: () => void): () => void;
  add(files: Iterable<File>, fields: ResourceUploadFields): void;
  cancel(id: number): void;
  retry(id: number): void;
  clearFinished(): void;
}

export function createUploadQueue(options: {
  send: SendResource;
  maxBytes: () => number | undefined;
  /** After each file the server accepted. */
  onUploaded: () => void;
  concurrency?: number;
}): UploadQueue {
  const limit = options.concurrency ?? 2;
  let list: readonly Upload[] = [];
  let next = 1;
  const listeners = new Set<() => void>();
  const controllers = new Map<number, AbortController>();

  const patch = (id: number, change: Partial<Upload>) => {
    list = list.map((u) => (u.id === id ? { ...u, ...change } : u));
    for (const l of listeners) l();
  };

  const run = async (item: Upload) => {
    const controller = new AbortController();
    controllers.set(item.id, controller);
    patch(item.id, { status: "sending", progress: 0 });
    const r = await options.send(item.file, item.fields, {
      signal: controller.signal,
      onProgress: (progress) => patch(item.id, { progress }),
    });
    controllers.delete(item.id);
    if (controller.signal.aborted && !r.ok) patch(item.id, { status: "cancelled" });
    else if (r.ok) {
      patch(item.id, {
        status: "done",
        progress: 1,
        duplicate: r.data.duplicate_of.length > 0,
      });
      options.onUploaded();
    } else patch(item.id, { status: "failed", message: errorMessage(r.error) });
    pump();
  };

  const pump = () => {
    for (const item of list) {
      if (controllers.size >= limit) return;
      if (item.status === "waiting") void run(item);
    }
  };

  /** Refuse what the server would refuse before sending it. */
  const check = (file: File): string | undefined => {
    const max = options.maxBytes();
    if (file.size === 0) return "That file is empty.";
    if (max !== undefined && file.size > max)
      return `Larger than the ${Math.floor(max / 1024 / 1024)} MB this server accepts.`;
    return undefined;
  };

  return {
    items: () => list,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    add(files, fields) {
      for (const file of files) {
        const message = check(file);
        list = [
          ...list,
          {
            id: next++,
            file,
            fields,
            progress: 0,
            status: message ? "failed" : "waiting",
            ...(message && { message }),
          },
        ];
      }
      for (const l of listeners) l();
      pump();
    },
    cancel(id) {
      const active = controllers.get(id);
      if (active) active.abort();
      else patch(id, { status: "cancelled" });
    },
    retry(id) {
      const item = list.find((u) => u.id === id);
      if (!item || check(item.file)) return;
      patch(id, { status: "waiting", progress: 0, message: "" });
      pump();
    },
    clearFinished() {
      list = list.filter((u) => u.status === "waiting" || u.status === "sending");
      for (const l of listeners) l();
    },
  };
}
