/** A suggestion before and after, both laid out from the document. Nothing is changed here. */
import { compileStylesheet, renderPage, toHtml } from "@rune/compiler";
import { commit, createId, type RuneDocument } from "@rune/document";
import type { Suggestion } from "@rune/engine/suggest";
import { useEffect, useMemo, useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { loadResources, type Resources } from "../export/layout.ts";

const HEIGHT = 900;

function pageHtml(doc: RuneDocument, pageId: string, resources: Resources): string {
  const assetUrl = (id: string) => resources.assetUrls.get(id);
  const css = [
    resources.fontCss,
    compileStylesheet(doc, [pageId], { mode: "export", assetUrl, motion: false }),
    "html,body{margin:0}html{overflow:hidden}",
  ].join("\n");
  const page = renderPage(doc, pageId, { mode: "export", assetUrl, classes: new Map() });
  // No scripts, no network: the frame may only draw what it is given.
  const policy =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${css.replaceAll("</", "<\\/")}</style><body class="${page.className}">${toHtml(page.children)}`;
}

function Frame({ title, html, size }: { title: string; html: string; size: [number, number] }) {
  const [width, height] = size;
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <div className="qp-shot" style={{ aspectRatio: `${width} / ${height}` }}>
        <iframe
          title={title}
          sandbox=""
          srcDoc={html}
          tabIndex={-1}
          style={{ width, height, scale: `calc(100cqw / ${width}px)` }}
        />
      </div>
    </figure>
  );
}

export function Preview({
  doc,
  pageId,
  suggestion,
  onApply,
  onClose,
}: {
  doc: RuneDocument;
  pageId: string;
  suggestion: Suggestion;
  onApply: () => void;
  onClose: () => void;
}) {
  const [resources, setResources] = useState<Resources | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    loadResources(doc, [pageId], abort.signal).then(setResources, () => undefined);
    return () => abort.abort();
  }, [doc, pageId]);
  const after = useMemo(() => {
    const result = commit(doc, suggestion.operations, { actor: "user", ids: createId });
    return result.ok ? result.doc : doc;
  }, [doc, suggestion]);
  const artboard = doc.pages[pageId]?.artboard;
  const size: [number, number] = [artboard?.width ?? 1280, artboard?.height ?? HEIGHT];
  return (
    <Dialog title={suggestion.reason} isOpen onOpenChange={(open) => !open && onClose()} wide>
      {resources ? (
        <div className="qp-compare">
          <Frame title="Before" html={pageHtml(doc, pageId, resources)} size={size} />
          <Frame title="After" html={pageHtml(after, pageId, resources)} size={size} />
        </div>
      ) : (
        <p className="hint">Loading…</p>
      )}
      <div className="dialog-actions">
        <Button variant="ghost" onPress={onClose}>
          Close
        </Button>
        <Button variant="primary" onPress={onApply}>
          Apply
        </Button>
      </div>
    </Dialog>
  );
}
