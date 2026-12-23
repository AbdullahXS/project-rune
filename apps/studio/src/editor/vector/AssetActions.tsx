/** Above the asset list: import an SVG, or add a shape or icon from the library. */
import type { VectorAsset } from "@rune/document";
import { FileCode, Shapes } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { centrePlacement, insertNode } from "../insert.ts";
import { useEditorStore } from "../store-context.tsx";

const LibraryDialog = lazy(() => import("./LibraryDialog.tsx"));

interface Report {
  title: string;
  messages: string[];
}

export function AssetActions() {
  const store = useEditorStore();
  const [library, setLibrary] = useState(false);
  const [report, setReport] = useState<Report | null>(null);

  const place = (asset: VectorAsset) => {
    const [, , w, h] = asset.viewBox;
    const k = Math.min(1, 320 / Math.max(w, h, 1)) * (Math.max(w, h) <= 48 ? 4 : 1);
    const at = centrePlacement(store, "rectangle");
    insertNode(
      store,
      "rectangle",
      { ...at, size: { w: Math.round(w * k) || 1, h: Math.round(h * k) || 1 } },
      { vector: asset },
    );
  };

  const importFile = async () => {
    const file = await getPlatform().files.open([".svg", "image/svg+xml"]);
    if (!file) return;
    const failed = (reason: string) =>
      setReport({ title: `${file.name} was not imported`, messages: [reason] });
    // The importer is loaded only when it is first needed.
    const { importSvg } = await import("./import-svg.ts");
    if (file.size > 1024 * 1024) return failed("The file is larger than 1 MB.");
    const result = importSvg(await file.text(), {
      name: file.name.replace(/\.svg$/i, "").slice(0, 120) || "Drawing",
    });
    if (!result.ok) return failed(result.reason);
    place(result.asset);
    if (result.warnings.length > 0) {
      setReport({ title: `${file.name} was imported with changes`, messages: result.warnings });
    }
  };

  return (
    <>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <Button onPress={() => void importFile()}>
          <FileCode size={14} aria-hidden /> Import SVG
        </Button>
        <Button onPress={() => setLibrary(true)}>
          <Shapes size={14} aria-hidden /> Shapes and icons
        </Button>
      </div>
      {library ? (
        <Suspense fallback={null}>
          <LibraryDialog
            onClose={() => setLibrary(false)}
            onPick={(asset) => {
              place(asset);
              setLibrary(false);
            }}
          />
        </Suspense>
      ) : null}
      {report ? (
        <Dialog title={report.title} isOpen onOpenChange={(open) => !open && setReport(null)}>
          <ul>
            {report.messages.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <div className="dialog-actions">
            <Button variant="primary" onPress={() => setReport(null)}>
              OK
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
