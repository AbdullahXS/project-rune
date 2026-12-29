/** What a delivered file looks like, small in the list and larger when asked for. */
import { useEffect, useRef, useState } from "react";
import type { ShareApi, SharedItem } from "./api.ts";

export const nameOf = (item: SharedItem) => item.path.split("/").at(-1) ?? "file";

export function ItemPreview({ api, item }: { api: ShareApi; item: SharedItem }) {
  const [url, setUrl] = useState<string>();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!item.has_preview) return;
    let gone = false;
    let made: string | undefined;
    void api.preview(item.id).then((r) => {
      if (gone || !r.ok) return;
      made = URL.createObjectURL(r.data);
      setUrl(made);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [api, item.id, item.has_preview]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  if (!url)
    return (
      <span className="sp-thumb" aria-hidden>
        {item.format.toUpperCase()}
      </span>
    );
  return (
    <>
      <button
        type="button"
        className="sp-thumb"
        aria-label={`Look at ${nameOf(item)}`}
        onClick={() => setOpen(true)}
      >
        <img src={url} alt="" />
      </button>
      {open ? (
        <dialog
          ref={dialog}
          className="sp-look"
          aria-label={nameOf(item)}
          onClose={() => setOpen(false)}
        >
          <img src={url} alt={nameOf(item)} />
          <div>
            <span>{nameOf(item)}</span>
            <button type="button" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </dialog>
      ) : null}
    </>
  );
}
