import { inheritedDirection, nodeClass, resolveDirection } from "@rune/compiler";
import type { RuneDocument, RuneNode } from "@rune/document";
import type { ElementType, ReactNode } from "react";
import { RichText } from "../text/rich-view.tsx";

const PLACEHOLDER: React.CSSProperties = {
  display: "grid",
  placeItems: "center",
  minHeight: 96,
  background: "#e9ebef",
  color: "#7a808c",
  font: "12px system-ui, sans-serif",
  border: "1px dashed #b7bcc6",
};

function Children({ doc, node }: { doc: RuneDocument; node: RuneNode }) {
  return node.children.map((id) => <RenderNode key={id} doc={doc} id={id} />);
}

/** Renders one Rune node as semantic HTML. All text goes through React text nodes. */
export function RenderNode({ doc, id }: { doc: RuneDocument; id: string }): ReactNode {
  const node = doc.nodes[id];
  if (!node || node.hidden) return null;
  const around = inheritedDirection(doc, node);
  const { dir } = resolveDirection(node, around);
  const common = { className: nodeClass(id), "data-rune-id": id, ...(dir && { dir }) };
  const label = node.a11y?.label;
  const aria = label ? { "aria-label": label } : {};

  switch (node.type) {
    case "root":
      return <Children doc={doc} node={node} />;
    case "section": {
      const Tag: ElementType = node.props.tag ?? "section";
      return (
        <Tag {...common} {...aria}>
          <Children doc={doc} node={node} />
        </Tag>
      );
    }
    case "frame": {
      const Tag: ElementType = node.props.tag ?? "div";
      return (
        <Tag {...common} {...aria}>
          <Children doc={doc} node={node} />
        </Tag>
      );
    }
    case "heading":
    case "text":
      return (
        <RichText
          node={node}
          around={around}
          attrs={{ ...common, ...(label && { "aria-label": label }) }}
        />
      );
    case "button":
      return node.props.href ? (
        <a {...common} {...aria} href={node.props.href}>
          {node.props.label}
        </a>
      ) : (
        <button {...common} {...aria} type="button">
          {node.props.label}
        </button>
      );
    case "link":
      return (
        <a
          {...common}
          {...aria}
          href={node.props.href}
          rel="noopener noreferrer"
          {...(node.props.newTab ? { target: "_blank" } : {})}
        >
          {node.props.text}
        </a>
      );
    case "image":
      // v0: asset bytes are not resolved yet, so images show a neutral placeholder box.
      return (
        <div {...common} role="img" aria-label={node.a11y?.alt ?? ""} style={PLACEHOLDER}>
          {node.props.assetId ? "Image" : "No image"}
        </div>
      );
    case "vector":
    case "icon":
      return (
        <div
          {...common}
          role="img"
          aria-label={label ?? ""}
          style={{ ...PLACEHOLDER, minHeight: 48, minWidth: 48 }}
        >
          {node.type}
        </div>
      );
    case "divider":
      return <hr {...common} />;
  }
}
