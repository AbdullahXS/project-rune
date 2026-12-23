import type { Operation, RuneNode } from "@rune/document";
import { Region } from "../engine/Region.tsx";
import { editorExtensions, SeveralPattern } from "./extensions.ts";
import { FrameInspector } from "./frames/FrameInspector.tsx";
import { ContentPanel } from "./inspector/ContentPanel.tsx";
import { DraftField } from "./inspector/DraftField.tsx";
import { ElementHeader } from "./inspector/ElementHeader.tsx";
import { LooksBar } from "./inspector/LooksBar.tsx";
import { StyleInspector } from "./inspector/StyleInspector.tsx";
import { ElementPath } from "./panels/ElementPath.tsx";
import { SectionStrip } from "./panels/SectionStrip.tsx";
import { useEditor, useEditorStore } from "./store-context.tsx";

export function Inspector() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const pageId = useEditor((s) => s.activePageId);
  const selected = useEditor((s) => s.selected);
  const frames = useEditor((s) => s.frames);
  const tool = useEditor((s) => s.tool);
  const node = selection ? doc.nodes[selection] : undefined;

  const run = (ops: Operation[], label: string, coalesceKey?: string): string | null => {
    const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };

  if (frames.length > 0 || (!node && tool === "frame")) {
    return <FrameInspector />;
  }

  if (!node) {
    const page = doc.pages[pageId];
    const rootNode = page && doc.nodes[page.rootId];
    return (
      <aside className="panel panel-right" aria-label="Inspector">
        <header className="eh">
          <h2 className="eh-title">Page</h2>
        </header>
        <section className="panel-section">
          {page ? (
            <>
              <DraftField
                key={page.id + page.name}
                label="Name"
                value={page.name}
                apply={(v) =>
                  run(
                    [{ type: "page.update", params: { pageId: page.id, name: v } }],
                    "Rename page",
                    `page:${page.id}`,
                  )
                }
              />
              {doc.meta.kind !== "website" ? null : (
                <DraftField
                  key={`${page.id}slug${page.slug}`}
                  label="Slug"
                  value={page.slug}
                  placeholder="Home"
                  apply={(v) =>
                    run(
                      [{ type: "page.update", params: { pageId: page.id, slug: v } }],
                      "Change slug",
                      `slug:${page.id}`,
                    )
                  }
                />
              )}
            </>
          ) : null}
        </section>
        {rootNode ? <StyleInspector key={rootNode.id} node={rootNode} /> : null}
      </aside>
    );
  }

  const nodes = selected.map((id) => doc.nodes[id]).filter((n): n is RuneNode => Boolean(n));
  if (nodes.length > 1) {
    return (
      <aside className="panel panel-right" aria-label="Inspector">
        <ElementHeader nodes={nodes} />
        <SectionStrip />
        <StyleInspector key={selected.join()} node={node} nodes={nodes} />
        <Region key={`pattern:${selected.join()}`} name="pattern">
          <SeveralPattern />
        </Region>
      </aside>
    );
  }

  const extension = (which: (id: string) => boolean) =>
    editorExtensions.inspector
      .filter((e) => which(e.id) && e.applies(node))
      .map(({ id, Component }) => (
        <Region key={`${id}:${node.id}`} name={id}>
          <Component node={node} />
        </Region>
      ));
  return (
    <aside className="panel panel-right" aria-label="Inspector">
      <ElementHeader nodes={nodes} />
      <SectionStrip />
      <ElementPath node={node} />
      {node.locked ? <p className="eh-note">This element is locked.</p> : null}
      <LooksBar node={node} />
      <StyleInspector key={node.id} node={node} picture={extension((id) => id === "picture")}>
        {extension((id) => id !== "picture")}
        <ContentPanel node={node} />
      </StyleInspector>
    </aside>
  );
}
