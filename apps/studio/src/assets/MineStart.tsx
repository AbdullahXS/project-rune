/** Own templates in New project: a whole project, or a page to begin with. */
import type { RuneDocument } from "@rune/document";
import { useState } from "react";
import type { WorkspaceId } from "../workspaces/registry.ts";
import { TemplateShelf } from "./TemplateShelf.tsx";
import { useTemplates } from "./use-templates.ts";

export default function MineStart({
  workspace,
  onChosen,
}: {
  workspace: WorkspaceId;
  onChosen: (doc: RuneDocument | null) => void;
}) {
  const list = useTemplates();
  const [picked, setPicked] = useState<string | null>(null);
  if (!list) return <p className="hint">Loading…</p>;
  const whole = list.filter((t) => t.scope !== "part");
  const fitting = whole.filter((t) => !t.workspace || t.workspace === workspace);
  return (
    <div className="tp-scroll">
      <TemplateShelf
        list={fitting}
        picked={picked}
        onPick={(template) => {
          setPicked(template.id);
          onChosen(template.doc);
        }}
      />
    </div>
  );
}
