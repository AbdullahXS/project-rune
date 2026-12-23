/**
 * Multipart POST with upload progress. `fetch` cannot report how much of a request body has been
 * sent, so this one call goes through XMLHttpRequest. Auth, refresh and errors stay in `client.ts`.
 */
export interface UploadOptions {
  /** 0..1 of the request body sent. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal | undefined;
}

export interface RawResponse {
  status: number;
  body: unknown;
}

export type SendForm = (
  url: string,
  form: FormData,
  headers: Record<string, string>,
  options: UploadOptions,
) => Promise<RawResponse>;

const aborted = () => new DOMException("The upload was cancelled", "AbortError");

export const xhrSend: SendForm = (url, form, headers, { onProgress, signal }) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(aborted());
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const done = () => signal?.removeEventListener("abort", abort);
    xhr.open("POST", url);
    xhr.withCredentials = true;
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      done();
      let body: unknown;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = undefined;
      }
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => {
      done();
      reject(new TypeError("Network request failed"));
    };
    xhr.onabort = () => {
      done();
      reject(aborted());
    };
    signal?.addEventListener("abort", abort);
    xhr.send(form);
  });
