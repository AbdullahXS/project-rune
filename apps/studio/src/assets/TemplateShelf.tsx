/** Own templates as cards: to begin from, to put in, to rename, pass on and delete. */
import type { RuneDocument } from "@rune/document";
import { Download, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { type KeyboardEvent, useCallback, useMemo, useState } from "react";
import { Form } from "react-aria-components";
import { reportError } from "../engine/errors.ts";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { FilmThumb } from "../features/projects/FilmThumb.tsx";
import { FrameThumb } from "../features/projects/FrameThumb.tsx";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog, IconButton, Menu, MenuItem, TextField } from "../ui/primitives.tsx";
import { fileName } from "./names.ts";
import { OWN_EXTENSION, packOwn } from "./own-file.ts";
import { removeTemplate, renameTemplate, SCOPE_NAMES, type Template } from "./templates.ts";
import { refreshTemplates } from "./use-templates.ts";
import "../features/projects/projects.css";
import "./assets.css";

export function DesignThumb({ doc }: { doc: RuneDocument }) {
  const urls = useAssetUrls(doc.assets);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  const film = doc.pageOrder.length <= 1 && Object.keys(doc.compositions ?? {}).length > 0;
  if (film) return <FilmThumb doc={doc} />;
  return <FrameThumb doc={doc} pageId={doc.pageOrder[0] ?? ""} assetUrl={assetUrl} />;
}

async function saveAsFile(template: Template) {
  const { records, files } = getPlatform();
  const value = await records.get("templates", template.id);
  const { file } = await packOwn({
    collections: { templates: [{ key: template.id, value }] },
    kits: [],
  });
  await files.save(file, `${fileName(template.name)}${OWN_EXTENSION}`);
}

export function TemplateShelf({
  list,
  query = "",
  picked,
  onPick,
  label = "My templates",
}: {
  list: readonly Template[];
  query?: string;
  /** The one that is chosen, where choosing does not close. */
  picked?: string | null;
  onPick: (template: Template) => void;
  label?: string;
}) {
  const [category, setCategory] = useState("");
  const [renaming, setRenaming] = useState<Template | null>(null);
  const [removing, setRemoving] = useState<Template | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const categories = useMemo(
    () => [...new Set(list.map((t) => t.category).filter(Boolean))].sort(),
    [list],
  );
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = list.filter(
    (t) =>
      (!category || t.category === category) &&
      words.every((w) =>
        `${t.name} ${t.category} ${SCOPE_NAMES[t.scope]}`.toLowerCase().includes(w),
      ),
  );
  const attempt = (work: () => Promise<unknown>, message: string) => async () => {
    setProblem(null);
    try {
      await work();
      await refreshTemplates();
    } catch (error) {
      reportError(error, "template");
      setProblem(message);
    }
  };
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    const cards = [...event.currentTarget.querySelectorAll<HTMLElement>(".tp-pick")];
    const at = cards.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    cards[at + step]?.focus();
  };

  if (list.length === 0) return <p className="home-note">No templates of your own</p>;
  return (
    <div className="tp">
      {categories.length > 1 ? (
        <fieldset className="np-categories">
          <legend className="sr-only">Category</legend>
          {["", ...categories].map((c) => (
            <button
              key={c || "all"}
              type="button"
              aria-pressed={category === c}
              onClick={() => setCategory(c)}
            >
              {c || "All"}
            </button>
          ))}
        </fieldset>
      ) : null}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      {shown.length === 0 ? <p className="home-note">No matches</p> : null}
      {/* biome-ignore lint/a11y/useSemanticElements: a grid of cards */}
      <div className="tp-grid" role="group" aria-label={label} onKeyDown={move}>
        {shown.map((t) => (
          <div key={t.id} className="tp-card" data-picked={t.id === picked || undefined}>
            <button
              type="button"
              className="tp-pick"
              aria-label={t.name}
              {...(picked !== undefined && { "aria-pressed": t.id === picked })}
              onClick={() => onPick(t)}
            >
              <span className="tp-thumb" data-scope={t.scope}>
                <DesignThumb doc={t.doc} />
              </span>
            </button>
            <span className="tp-foot">
              <span className="as-words">
                <span>{t.name}</span>
                <small>{[SCOPE_NAMES[t.scope], t.category].filter(Boolean).join(" · ")}</small>
              </span>
              <Menu trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${t.name}`} />}>
                <MenuItem icon={Pencil} onAction={() => setRenaming(t)}>
                  Rename…
                </MenuItem>
                <MenuItem
                  icon={Download}
                  onAction={attempt(() => saveAsFile(t), "The file could not be made.")}
                >
                  Save as file…
                </MenuItem>
                <MenuItem icon={Trash2} onAction={() => setRemoving(t)}>
                  Delete…
                </MenuItem>
              </Menu>
            </span>
          </div>
        ))}
      </div>
      {renaming ? (
        <NameDialog
          template={renaming}
          onClose={() => setRenaming(null)}
          onSave={(name, group) => {
            setRenaming(null);
            void attempt(
              () => renameTemplate(renaming.id, name, group),
              "The template could not be renamed.",
            )();
          }}
        />
      ) : null}
      {removing ? (
        <Dialog
          title={`Delete “${removing.name}”?`}
          isOpen
          onOpenChange={(open) => !open && setRemoving(null)}
        >
          <p>Designs made from it stay as they are.</p>
          <div className="dialog-actions">
            <Button onPress={() => setRemoving(null)}>Cancel</Button>
            <Button
              variant="danger"
              onPress={() => {
                setRemoving(null);
                void attempt(
                  () => removeTemplate(removing.id),
                  "The template could not be deleted.",
                )();
              }}
            >
              Delete
            </Button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function NameDialog({
  template,
  onSave,
  onClose,
}: {
  template: Template;
  onSave: (name: string, category: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(template.name);
  const [category, setCategory] = useState(template.category);
  return (
    <Dialog title="Rename template" isOpen onOpenChange={(open) => !open && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name, category);
        }}
      >
        <TextField label="Name" value={name} onChange={setName} maxLength={120} autoFocus />
        <TextField label="Category" value={category} onChange={setCategory} maxLength={60} />
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim()}>
            Rename
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
