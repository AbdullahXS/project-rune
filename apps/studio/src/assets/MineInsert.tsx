/** Own templates in the Insert window. */
import { useState } from "react";
import { useEditorStore } from "../editor/store-context.tsx";
import { TemplateShelf } from "./TemplateShelf.tsx";
import { insertTemplate } from "./templates.ts";
import { useTemplates } from "./use-templates.ts";

export default function MineInsert({ query, onDone }: { query: string; onDone: () => void }) {
  const store = useEditorStore();
  const list = useTemplates();
  const [problem, setProblem] = useState<string | null>(null);
  if (!list) return <p className="insert-empty">Loading…</p>;
  return (
    <div className="tp-scroll">
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <TemplateShelf
        list={list.filter((t) => t.scope !== "project")}
        query={query}
        onPick={(template) => {
          const result = insertTemplate(store, template);
          if (result.ok) onDone();
          else setProblem(result.message ?? "It could not be put in.");
        }}
      />
    </div>
  );
}
