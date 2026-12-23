import type { Operation, RuneNode } from "@rune/document";
import { Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from "react-aria-components";
import { Button } from "../ui/primitives.tsx";
import { editorExtensions } from "./extensions.ts";
import { FrameInspector } from "./frames/FrameInspector.tsx";
import { DraftField } from "./inspector/DraftField.tsx";
import { LinkField } from "./inspector/LinkField.tsx";
import { ImageFields, InstanceFields, NamingFields } from "./inspector/NodeSections.tsx";
import { StyleInspector } from "./inspector/StyleInspector.tsx";
import { contentKey, contentOf, typeLabel } from "./node-meta.tsx";
import { useEditor, useEditorStore } from "./store-context.tsx";

export function Inspector() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const mode = useEditor((s) => s.mode);
  const pageId = useEditor((s) => s.activePageId);
  const selected = useEditor((s) => s.selected);
  const frames = useEditor((s) => s.frames);
  const tool = useEditor((s) => s.tool);
  const node = selection ? doc.nodes[selection] : undefined;

  const editVector = (assetId: string | null) => store.getState().editVector(assetId);
  const run = (ops: Operation[], label: string, coalesceKey?: string): string | null => {
    const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };

  if (frames.length > 0 || (!node && tool === "frame")) {
    return <FrameInspector />;
  }

  if (!node) {
    const page = doc.pages[pageId];
    return (
      <aside className="panel panel-right" aria-label="Inspector">
        <section className="panel-section">
          <h2 className="panel-title">Page</h2>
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
              {doc.meta.kind === "graphic" ? null : (
                <DraftField
                  key={`${page.id}slug${page.slug}`}
                  label="Slug"
                  value={page.slug}
                  hint="Leave empty for the home page."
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
          <p className="hint">Select something on the page to edit it.</p>
        </section>
      </aside>
    );
  }

  const nodes = selected.map((id) => doc.nodes[id]).filter((n): n is RuneNode => Boolean(n));
  if (nodes.length > 1) {
    return (
      <aside className="panel panel-right" aria-label="Inspector">
        <section className="panel-section">
          <h2 className="panel-title">{nodes.length} elements selected</h2>
          <p className="hint">A change here applies to every one of them.</p>
        </section>
        <StyleInspector key={selected.join()} node={node} nodes={nodes} />
      </aside>
    );
  }

  const key = contentKey(node);
  const isLocked = Boolean(node.locked);
  return (
    <aside className="panel panel-right" aria-label="Inspector">
      <section className="panel-section">
        <h2 className="panel-title">{typeLabel(node.type, mode)}</h2>
        <DraftField
          key={`${node.id}-name`}
          label="Name"
          value={node.name ?? ""}
          apply={(v) =>
            run(
              [{ type: "node.rename", params: { nodeId: node.id, name: v || null } }],
              "Rename",
              `name:${node.id}`,
            )
          }
        />
        {key ? (
          <DraftField
            key={`${node.id}-content`}
            label={node.type === "button" ? "Label" : "Text"}
            value={contentOf(node)}
            multiline={node.type === "text"}
            apply={(v) =>
              run(
                [{ type: "node.updateProps", params: { nodeId: node.id, props: { [key]: v } } }],
                "Edit text",
                `text:${node.id}`,
              )
            }
          />
        ) : null}
        {node.type === "heading" ? (
          <Select
            aria-label="Heading level"
            selectedKey={String(node.props.level)}
            onSelectionChange={(k) =>
              run(
                [
                  {
                    type: "node.updateProps",
                    params: { nodeId: node.id, props: { level: Number(k) } },
                  },
                ],
                "Heading level",
              )
            }
            className="field"
          >
            <Label className="field-label">{mode === "guided" ? "Size" : "Level"}</Label>
            <Button style={{ justifyContent: "space-between" }}>
              <SelectValue />
              <span aria-hidden>▾</span>
            </Button>
            <Popover className="menu">
              <ListBox style={{ outline: "none" }}>
                {[1, 2, 3, 4, 5, 6].map((l) => (
                  <ListBoxItem key={l} id={String(l)} textValue={`H${l}`} className="menu-item">
                    {mode === "guided"
                      ? l === 1
                        ? "Largest (H1)"
                        : l === 2
                          ? "Large (H2)"
                          : `H${l}`
                      : `h${l}`}
                  </ListBoxItem>
                ))}
              </ListBox>
            </Popover>
          </Select>
        ) : null}
        {node.type === "link" || node.type === "button" ? (
          <LinkField
            key={`${node.id}-href`}
            label="Link address"
            value={node.props.href ?? ""}
            apply={(v) =>
              run(
                [
                  {
                    type: "node.updateProps",
                    params: {
                      nodeId: node.id,
                      props: { href: v === "" && node.type === "button" ? undefined : v },
                    },
                  },
                ],
                "Edit link",
                `href:${node.id}`,
              )
            }
          />
        ) : null}
        {node.type === "image" ? <ImageFields node={node} /> : null}
        {node.type === "instance" ? <InstanceFields node={node} /> : null}
        {(node.type === "vector" || node.type === "icon") &&
        node.props.assetId &&
        editorExtensions.vectorEditor ? (
          <Button onPress={() => editVector(node.props.assetId)}>Edit shape</Button>
        ) : null}
        <NamingFields node={node} />
        {isLocked ? <p className="hint">This element is locked.</p> : null}
      </section>
      <StyleInspector key={node.id} node={node} />
      {editorExtensions.inspector
        .filter((extension) => extension.applies(node))
        .map(({ id, Component }) => (
          <Component key={id} node={node} />
        ))}
      {mode === "advanced" ? (
        <section className="panel-section">
          <h2 className="panel-title">Details</h2>
          <dl className="kv">
            <dt>Type</dt>
            <dd>{node.type}</dd>
            <dt>Id</dt>
            <dd title={node.id}>{node.id}</dd>
            <dt>Children</dt>
            <dd>{node.children.length}</dd>
          </dl>
        </section>
      ) : null}
    </aside>
  );
}
