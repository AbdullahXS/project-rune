/** Once for each opening of a project: some of its files are not on this device. */
import { X } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { useMissing } from "../../assets/missing.ts";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { useEditor } from "../store-context.tsx";
import "../inspector/rules.css";
import "../../assets/assets.css";

const FilesDialog = lazy(() => import("./FilesDialog.tsx"));

export function FilesNotice() {
  const assets = useEditor((s) => s.doc.assets);
  const { missing } = useMissing(assets);
  const [closed, setClosed] = useState(false);
  const [open, setOpen] = useState(false);
  const note =
    missing.size > 0 && !closed ? (
      <div className="refusal fd-notice" role="status">
        <span>
          {missing.size === 1 ? "1 file is missing" : `${missing.size} files are missing`}
        </span>
        <Button
          onPress={() => {
            setOpen(true);
            setClosed(true);
          }}
        >
          Find
        </Button>
        <IconButton icon={X} label="Close" onPress={() => setClosed(true)} />
      </div>
    ) : null;
  return (
    <>
      {note ? createPortal(note, document.body) : null}
      {open ? (
        <Suspense fallback={null}>
          <FilesDialog onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
