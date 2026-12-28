import type { Operation, RuneNode } from "@rune/document";
import { File } from "lucide-react";
import { Region } from "../engine/Region.tsx";
import { NameTitle } from "./controls/NameTitle.tsx";
import {
  ComponentSettings,
  editorExtensions,
  PageLayout,
  PageSettings,
  SeveralCutouts,
  SeveralPattern,
  SeveralSettings,
} from "./extensions.ts";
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
  const mode = useEditor((s) => s.mode);
  const componentId = useEditor((s) => s.componentId);
  const node = selection ? doc.nodes[selection] : undefined;

  const run = (ops: Operation[], label: string, coalesceKey?: string): string | null => {
    const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };

  if (frames.length > 0 || (!node && tool === "frame")) {
    return <FrameInspector />;
  }

  if (!node && componentId) {
    return (
      <aside className="panel panel-right" aria-label="Inspector">
        <header className="eh">
          <h2 className="eh-title">{doc.components?.[componentId]?.name}</h2>
        </header>
        <Region key={componentId} name="variants">
          <ComponentSettings />
        </Region>
      </aside>
    );
  }

  if (!node) {
    const page = doc.pages[pageId];
    const rootNode = page && doc.nodes[page.rootId];
    return (
      <aside className="panel panel-right" aria-label="Inspector">
        {mode === "advanced" ? <SectionStrip /> : null}
        <header className="eh">
          <span className="eh-kind">
            <File size={16} strokeWidth={1.5} aria-hidden />
            <span className="sr-only">Page</span>
          </span>
          {page ? (
            <NameTitle
              key={page.id}
              label="Name"
              className="eh-title"
              name={page.name}
              action
              onRename={(name) =>
                name &&
                run([{ type: "page.update", params: { pageId: page.id, name } }], "Rename page")
              }
            />
          ) : null}
        </header>
        {page && doc.meta.kind === "website" ? (
          <section className="panel-section">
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
          </section>
        ) : null}
        {page ? (
          <Region key={page.id} name="page">
            <PageSettings pageId={page.id} />
          </Region>
        ) : null}
        <PageLayout pageIds={[pageId]} />
        {rootNode ? <StyleInspector key={rootNode.id} node={rootNode} /> : null}
      </aside>
    );
  }

  const nodes = selected.map((id) => doc.nodes[id]).filter((n): n is RuneNode => Boolean(n));
  if (nodes.length > 1) {
    return (
      <aside className="panel panel-right" aria-label="Inspector">
        {mode === "advanced" ? <SectionStrip /> : null}
        <ElementHeader nodes={nodes} />
        <Region key={`several:${selected.join()}`} name="several">
          <SeveralSettings nodes={nodes} />
        </Region>
        <StyleInspector key={selected.join()} node={node} nodes={nodes} />
        <Region key={`pattern:${selected.join()}`} name="pattern">
          <SeveralPattern />
        </Region>
        <Region key={`cutouts:${selected.join()}`} name="cutouts">
          <SeveralCutouts />
        </Region>
      </aside>
    );
  }

  const PLACED = ["picture", "shape", "motion"];
  const extension = (which: (id: string) => boolean) => {
    const list = editorExtensions.inspector
      .filter((e) => which(e.id) && e.applies(node))
      .map(({ id, Component }) => (
        <Region key={`${id}:${node.id}`} name={id}>
          <Component node={node} />
        </Region>
      ));
    return list.length > 0 ? list : null;
  };
  return (
    <aside className="panel panel-right" aria-label="Inspector">
      {mode === "advanced" ? <SectionStrip /> : null}
      <ElementHeader nodes={nodes} />
      <ElementPath node={node} />
      {node.locked ? <p className="eh-note">This element is locked.</p> : null}
      <LooksBar node={node} />
      <StyleInspector
        key={node.id}
        node={node}
        picture={extension((id) => id === "picture")}
        shape={extension((id) => id === "shape")}
        motion={extension((id) => id === "motion")}
      >
        {extension((id) => !PLACED.includes(id))}
        <ContentPanel node={node} />
      </StyleInspector>
    </aside>
  );
}
