import type { RuneDocument } from "@rune/document";
import { useEffect, useId, useState } from "react";
import { useEditor } from "../store-context.tsx";

/** In-project destinations: pages (`/slug`) and the anchors on them. */
export function linkTargets(doc: RuneDocument, pageId: string): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (const id of doc.pageOrder) {
    const page = doc.pages[id];
    if (!page || page.artboard) continue;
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
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  useEffect(() => {
    setDraft(value);
    setError(null);
  }, [value]);
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        list={`${id}-targets`}
        value={draft}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setDraft(e.target.value);
          setError(apply(e.target.value));
        }}
      />
      <datalist id={`${id}-targets`}>
        {linkTargets(doc, pageId).map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </datalist>
      <span
        id={`${id}-hint`}
        className={error ? "field-error" : "field-hint"}
        role={error ? "alert" : undefined}
      >
        {error ?? "A page, #anchor, https://, mailto: or tel:"}
      </span>
    </div>
  );
}
