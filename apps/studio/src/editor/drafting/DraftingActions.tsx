/** Above the asset list: a new technical drawing, or one from a DXF file. */
import { DraftingCompass } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useEditorStore } from "../store-context.tsx";

const DxfDialog = lazy(() => import("./DxfDialog.tsx"));

export function DraftingActions() {
  const store = useEditorStore();
  const [file, setFile] = useState<File | null>(null);
  return (
    <>
      <Menu
        trigger={
          <Button aria-label="Technical drawing">
            <DraftingCompass size={18} strokeWidth={1.5} aria-hidden /> Drawing
          </Button>
        }
      >
        <MenuItem
          id="new"
          // The drawing engine is loaded only when it is first needed.
          onAction={() =>
            void import("./make.ts").then((m) => m.placeDrafting(store, "Technical drawing"))
          }
        >
          New technical drawing
        </MenuItem>
        <MenuItem
          id="dxf"
          onAction={() =>
            void getPlatform()
              .files.open([".dxf", "image/vnd.dxf"])
              .then((f) => f && setFile(f))
          }
        >
          Open DXF
        </MenuItem>
      </Menu>
      {file ? (
        <Suspense fallback={null}>
          <DxfDialog file={file} onClose={() => setFile(null)} />
        </Suspense>
      ) : null}
    </>
  );
}
