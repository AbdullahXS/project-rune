/** "Save as template": the project, the open page or what is selected on it. */
import { useMemo, useState } from "react";
import { Form } from "react-aria-components";
import { getBridge } from "../editor/bridge.ts";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { reportError } from "../engine/errors.ts";
import { Button, Dialog, Segmented, TextField } from "../ui/primitives.tsx";
import { DesignThumb } from "./TemplateShelf.tsx";
import { draftOf, SCOPE_NAMES, type Scope, saveTemplate } from "./templates.ts";
import { refreshTemplates, useTemplates } from "./use-templates.ts";
import "./assets.css";

export default function SaveTemplate({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const selected = useEditor((s) => s.selected);
  const film = useEditor((s) => s.compositionId !== null);
  const known = useTemplates();
  const scopes: Scope[] = film
    ? ["project"]
    : selected.length > 0
      ? ["part", "page", "project"]
      : ["page", "project"];
  const [scope, setScope] = useState<Scope>(scopes[0] ?? "project");
  const suggested =
    scope === "project"
      ? doc.meta.name
      : scope === "page"
        ? (doc.pages[pageId]?.name ?? "Page")
        : (doc.nodes[selected.at(-1) ?? ""]?.name ?? "Part");
  const [typed, setTyped] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const name = typed ?? suggested;
  const box =
    scope === "part" && selected.length === 1 ? getBridge(store)?.box(selected[0] ?? "") : null;
  const [width, height] = [box?.width, box?.height];
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are what the draft is made of
  const draft = useMemo(() => {
    try {
      const size = width && height ? { width, height } : undefined;
      return draftOf(store, { scope, name: "Preview", category: "", size });
    } catch {
      return null;
    }
  }, [store, doc, pageId, selected, scope, width, height]);
  const categories = [...new Set((known ?? []).map((t) => t.category).filter(Boolean))].sort();

  const save = async () => {
    if (!draft || busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const size = width && height ? { width, height } : undefined;
      await saveTemplate(draftOf(store, { scope, name, category, size }));
      await refreshTemplates();
      setSaved(true);
    } catch (e) {
      reportError(e, "save template");
      setError(e instanceof Error ? e.message : "The template could not be saved.");
      setBusy(false);
    }
  };

  if (saved) {
    return (
      <Dialog title="Template saved" isOpen onOpenChange={(open) => !open && onClose()}>
        <p role="status">
          {scope === "part"
            ? "Find it in Insert, under Mine."
            : scope === "page"
              ? "Find it in New project and in Insert, under Mine."
              : "Find it in New project, under Mine."}
        </p>
        <div className="dialog-actions">
          <Button variant="primary" autoFocus onPress={onClose}>
            Done
          </Button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Save as template" isOpen onOpenChange={(open) => !open && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {scopes.length > 1 ? (
          <Segmented
            label="What to save"
            value={scope}
            onChange={setScope}
            options={scopes.map((value) => ({ id: value, label: SCOPE_NAMES[value] }))}
          />
        ) : null}
        <span className="tp-thumb tp-large" data-scope={scope}>
          {draft ? <DesignThumb doc={draft.doc} /> : <span>Nothing to save yet</span>}
        </span>
        <TextField label="Name" value={name} onChange={setTyped} maxLength={120} autoFocus />
        <TextField label="Category" value={category} onChange={setCategory} maxLength={60} />
        {categories.length > 0 ? (
          <div className="as-chips">
            {categories.slice(0, 12).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={c === category}
                onClick={() => setCategory(c === category ? "" : c)}
              >
                {c}
              </button>
            ))}
          </div>
        ) : null}
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!draft || busy || !name.trim()}>
            Save
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
