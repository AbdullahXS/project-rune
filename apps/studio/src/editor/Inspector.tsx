import type { Operation } from "@rune/document";
import { useEffect, useState } from "react";
import { Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from "react-aria-components";
import { Button, TextField } from "../ui/primitives.tsx";
import { StyleInspector } from "./inspector/StyleInspector.tsx";
import { contentKey, contentOf, typeLabel } from "./node-meta.tsx";
import { useEditor, useEditorStore } from "./store-context.tsx";

/** Local draft + inline error. A rejected commit leaves the document unchanged and shows why. */
function DraftField({
  label,
  value,
  apply,
  multiline,
  hint,
}: {
  label: string;
  value: string;
  apply: (next: string) => string | null;
  multiline?: boolean;
  hint?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(value);
    setError(null);
  }, [value]);
  return (
    <TextField
      label={label}
      value={draft}
      multiline={multiline}
      error={error}
      {...(hint ? { hint } : {})}
      onChange={(next) => {
        setDraft(next);
        setError(apply(next));
      }}
    />
  );
}

export function Inspector() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const mode = useEditor((s) => s.mode);
  const pageId = useEditor((s) => s.activePageId);
  const node = selection ? doc.nodes[selection] : undefined;

  const run = (ops: Operation[], label: string, coalesceKey?: string): string | null => {
    const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };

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
            </>
          ) : null}
          <p className="hint">Select something on the page to edit it.</p>
        </section>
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
          <DraftField
            key={`${node.id}-href`}
            label="Link address"
            value={node.props.href ?? ""}
            hint="https://, mailto:, tel:, #anchor or /path"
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
        {isLocked ? <p className="hint">This element is locked.</p> : null}
      </section>
      <StyleInspector key={node.id} node={node} />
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
