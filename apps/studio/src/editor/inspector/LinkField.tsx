import type { RuneDocument } from "@rune/document";
import { Link2 } from "lucide-react";
import { useMemo } from "react";
import { useEditor } from "../store-context.tsx";
import { WordField } from "./words.tsx";

/** In-project destinations: pages (`/slug`) and the anchors on them. */
export function linkTargets(doc: RuneDocument, pageId: string): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (const id of doc.pageOrder) {
    const page = doc.pages[id];
    if (!page) continue;
    const path = `/${page.slug}`;
    out.push({ value: path, label: `Page: ${page.name}` });
    const walk = (nodeId: string) => {
      const node = doc.nodes[nodeId];
      if (!node) return;
      if (node.anchor) {
        out.push({
          value: id === pageId ? `#${node.anchor}` : `${path}#${node.anchor}`,
          label: `${page.name}: ${node.anchor}`,
        });
      }
      node.children.forEach(walk);
    };
    walk(page.rootId);
  }
  return out;
}

export function LinkField({
  label,
  value,
  placeholder,
  apply,
}: {
  label: string;
  value: string;
  placeholder?: string;
  apply: (next: string) => string | null;
}) {
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const targets = useMemo(() => linkTargets(doc, pageId), [doc, pageId]);
  return (
    <WordField
      label={label}
      icon={Link2}
      value={value}
      placeholder={placeholder || "Page or address"}
      apply={apply}
      suggestions={targets}
      hint="A page, #anchor, https://, mailto: or tel:"
    />
  );
}
