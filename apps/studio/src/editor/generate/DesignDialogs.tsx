import { lazy, Suspense } from "react";
import { useStore } from "zustand";
import { Region } from "../../engine/Region.tsx";
import { useEngineSettings } from "../../engine/settings.ts";
import { useEditor } from "../store-context.tsx";
import { designDialog, openDesignDialog } from "./state.ts";

const VersionsDialog = lazy(() => import("./VersionsDialog.tsx"));
const SizeDialog = lazy(() => import("./SizeDialog.tsx"));
const NewDesignDialog = lazy(() => import("./NewDesignDialog.tsx"));

const close = () => openDesignDialog(null);

export function DesignDialogs() {
  const open = useStore(designDialog, (s) => s.open);
  const off = useEngineSettings().off.includes("generate");
  const pages = useEditor((s) => s.doc.pages);
  if (!open || off || (open.kind !== "new" && !pages[open.pageId])) return null;
  return (
    <Region name="Design">
      <Suspense fallback={null}>
        {open.kind === "versions" ? <VersionsDialog pageId={open.pageId} onClose={close} /> : null}
        {open.kind === "size" ? <SizeDialog pageId={open.pageId} onClose={close} /> : null}
        {open.kind === "new" ? <NewDesignDialog onClose={close} /> : null}
      </Suspense>
    </Region>
  );
}
