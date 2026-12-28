/** Overlap and safe area of the open page, checked when asked. */
import { lazy, Suspense, useEffect, useState } from "react";
import { VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { Button } from "../../ui/primitives.tsx";
import { showElements } from "../export/PreflightList.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Findings } from "./Findings.tsx";
import type { LayoutFinding } from "./measure.ts";

const TryTextDialog = lazy(() => import("../try-text/TryTextDialog.tsx"));

export function LayoutCheck() {
  const [trying, setTrying] = useState(false);
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<{
    doc: typeof doc;
    pageId: string;
    findings: LayoutFinding[];
  } | null>(null);
  // What was found describes the page as it was.
  const current = result?.doc === doc && result.pageId === pageId ? result : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of either starts afresh
  useEffect(() => setFailed(false), [doc, pageId]);

  const run = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const { layoutFindings, measurePages } = await import("./measure.ts");
      const pages = await measurePages(doc, [pageId], VIEWPORT_WIDTH.desktop);
      setResult({ doc, pageId, findings: layoutFindings(pages) });
    } catch (error) {
      console.error("Layout check failed", error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="lc" aria-label="Overlap and safe area">
      <div className="lc-head">
        <h3>Overlap and safe area</h3>
        <Button isDisabled={busy} onPress={() => void run()}>
          {busy ? "Checking…" : "Check"}
        </Button>
      </div>
      <Button onPress={() => setTrying(true)}>Try longer text</Button>
      {trying ? (
        <Suspense fallback={null}>
          <TryTextDialog onClose={() => setTrying(false)} />
        </Suspense>
      ) : null}
      {failed ? (
        <p className="field-error" role="alert">
          The page could not be checked.
        </p>
      ) : null}
      {current && current.findings.length === 0 ? (
        <p className="lc-none" role="status">
          Nothing found
        </p>
      ) : null}
      {current?.findings.length ? (
        <Findings
          doc={doc}
          findings={current.findings}
          onShow={(f) => showElements(store, doc, f.nodeIds)}
        />
      ) : null}
    </section>
  );
}
