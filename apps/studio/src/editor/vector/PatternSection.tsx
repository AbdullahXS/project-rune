/** Several selected elements, whatever they are, repeated together as one pattern. */
import { lazy, Suspense, useState } from "react";
import { viewportWidth } from "../../store/editor-store.ts";
import { Button } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { PanelSection } from "../controls/index.tsx";
import { useEditorStore } from "../store-context.tsx";
import "./vector.css";

const PatternDialog = lazy(() => import("./PatternDialog.tsx"));

interface Taken {
  picture: string;
  ratio: number;
}

export default function PatternSection() {
  const store = useEditorStore();
  const [taken, setTaken] = useState<Taken | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { doc, selected, activePageId, viewport } = store.getState();
      const [{ isolated }, { renderPageImage }] = await Promise.all([
        import("../canvas/copy-image.ts"),
        import("../export/raster.ts"),
      ]);
      const boxes = selected.flatMap((id) => getBridge(store)?.box(id) ?? []);
      const widest = Math.max(1, ...boxes.map((b) => Math.max(b.width, b.height)));
      // Without what lies around and behind them, and sharp enough for a large motif.
      const image = await renderPageImage(isolated(doc, selected), activePageId, {
        format: "png",
        scale: Math.max(1, Math.min(4, 800 / widest)),
        selection: selected,
        viewportWidth: viewportWidth(doc, viewport),
      });
      const picture = await new Promise<string>((done, fail) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result as string);
        reader.onerror = () => fail(reader.error);
        reader.readAsDataURL(image.blob);
      });
      setTaken({ picture, ratio: image.width / image.height });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The pattern could not be drawn.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PanelSection id="pattern-several" title="Pattern">
      <Button isDisabled={busy} onPress={() => void start()}>
        Make pattern
      </Button>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      {taken ? (
        <Suspense fallback={null}>
          <PatternDialog
            source={taken}
            name="Mixed"
            ratio={taken.ratio}
            onClose={() => setTaken(null)}
          />
        </Suspense>
      ) : null}
    </PanelSection>
  );
}
