import { outputPages, type RuneDocument } from "@rune/document";
import { useMemo } from "react";
import { useEditor } from "../store-context.tsx";
import { ScreenField } from "./ScreenField.tsx";
import { WordField } from "./words.tsx";

/** In-project destinations: pages (`/slug`) and the anchors on them. */
export function linkTargets(doc: RuneDocument, pageId: string): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (const id of outputPages(doc)) {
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
  empty,
  apply,
}: {
  label: string;
  value: string;
  placeholder?: string;
  /** What it means to choose nothing, where that is possible. */
  empty?: string | undefined;
  apply: (next: string) => string | null;
}) {
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const targets = useMemo(() => linkTargets(doc, pageId), [doc, pageId]);
  // Only a website has addresses that people know; an app has screens.
  if (doc.meta.kind !== "website") {
    return <ScreenField label={label} value={value} empty={empty} apply={apply} />;
  }
  return (
    <WordField
      label={label}
      value={value}
      placeholder={placeholder || "Page or address"}
      apply={apply}
      suggestions={targets}
      hint="A page, #anchor, https://, mailto: or tel:"
    />
  );
}
