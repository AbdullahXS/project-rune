/** What the element says and where it leads: words, level, link, icon, picture, names. */
import type { Operation, RuneNode } from "@rune/document";
import { Button } from "../../ui/primitives.tsx";
import { PanelSection } from "../controls/index.tsx";
import { editorExtensions } from "../extensions.ts";
import { contentKey, contentOf } from "../node-meta.tsx";
import { useEditorStore } from "../store-context.tsx";
import { ButtonIconFields } from "./ButtonIconFields.tsx";
import { DraftField } from "./DraftField.tsx";
import { LinkField } from "./LinkField.tsx";
import { ImageFields, InstanceFields, NamingFields } from "./NodeSections.tsx";
import { PickField } from "./value-fields.tsx";

const LEVELS = ["1", "2", "3", "4", "5", "6"].map((id) => ({ id, label: `Heading ${id}` }));

export const hasContent = (node: RuneNode) => node.type !== "root" && node.type !== "divider";

export function ContentPanel({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const key = contentKey(node);
  const props = (next: Record<string, unknown>, label: string, coalesceKey?: string) => {
    const op = { type: "node.updateProps", params: { nodeId: node.id, props: next } } as Operation;
    const r = store.getState().dispatch([op], { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };
  if (!hasContent(node)) return null;
  const asset = node.type === "vector" || node.type === "icon" ? node.props.assetId : null;
  return (
    <PanelSection id="content" title="Content">
      {key ? (
        <DraftField
          key={`${node.id}-content`}
          label={node.type === "button" ? "Label" : "Text"}
          value={contentOf(node)}
          multiline={node.type === "text"}
          apply={(v) => props({ [key]: v }, "Edit text", `text:${node.id}`)}
        />
      ) : null}
      {node.type === "heading" ? (
        <div className="field">
          <span className="field-label">Level</span>
          <PickField
            label="Heading level"
            value={String(node.props.level)}
            options={LEVELS}
            onChange={(v) => props({ level: Number(v) }, "Heading level")}
          />
        </div>
      ) : null}
      {node.type === "link" || node.type === "button" ? (
        <LinkField
          key={`${node.id}-href`}
          label="Link address"
          value={node.props.href ?? ""}
          apply={(v) =>
            props(
              { href: v === "" && node.type === "button" ? undefined : v },
              "Edit link",
              `href:${node.id}`,
            )
          }
        />
      ) : null}
      {node.type === "button" ? <ButtonIconFields key={node.id} node={node} /> : null}
      {node.type === "image" ? <ImageFields node={node} /> : null}
      {node.type === "instance" ? <InstanceFields node={node} /> : null}
      {asset && editorExtensions.vectorEditor ? (
        <Button onPress={() => store.getState().editVector(asset)}>Edit shape</Button>
      ) : null}
      <NamingFields node={node} />
    </PanelSection>
  );
}
