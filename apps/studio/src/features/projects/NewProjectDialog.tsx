import { createDocument, type RuneDocument } from "@rune/document";
import { createFromTemplate, TEMPLATES } from "@rune/patterns";
import { useMemo, useState } from "react";
import { Form, Label as RacLabel, Radio, RadioGroup } from "react-aria-components";
import { navigate } from "../../app/router.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { KIND_LABEL } from "./format.ts";
import { TemplatePreview } from "./TemplatePreview.tsx";

type Kind = RuneDocument["meta"]["kind"];
const BLANK = "blank";

/** Name, then a starting point: a blank page or a whole-site template. Creates and opens the editor. */
export function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("website");
  const [choice, setChoice] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Previews render the real template with its default DNA; built once per dialog, not per card.
  const previews = useMemo(
    () =>
      open
        ? Object.fromEntries(
            TEMPLATES.map((t) => [t.id, createFromTemplate(t.id, { name: t.name })]),
          )
        : {},
    [open],
  );

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const doc =
        choice === BLANK
          ? createDocument({ name: trimmed, kind })
          : createFromTemplate(choice, { name: trimmed });
      await getPlatform().projects.put(doc);
      navigate({ name: "editor", id: doc.id });
    } catch (e) {
      console.error("Could not create project", e);
      setError("The project could not be saved in this browser.");
      setBusy(false);
    }
  };

  return (
    <Dialog title="New project" isOpen={open} onOpenChange={(o) => !o && onClose()} wide>
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 16, minHeight: 0 }}
      >
        <TextField
          label="Name"
          value={name}
          onChange={setName}
          autoFocus
          maxLength={200}
          isRequired
        />
        {/* Enter on a card creates the project (a radio has no implicit submit). */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: key handler delegates for the radio cards inside */}
        <div
          onKeyDown={(e) => {
            if (e.key === "Enter" && !busy) {
              e.preventDefault();
              void create();
            }
          }}
        >
          <RadioGroup value={choice} onChange={setChoice} className="field template-field">
            <RacLabel className="field-label">Start from</RacLabel>
            <div className="template-grid">
              <Radio value={BLANK} className="template-card" aria-label="Blank. An empty page.">
                <div className="template-preview template-blank" aria-hidden>
                  <span>Empty page</span>
                </div>
                <span className="template-name">Blank</span>
                <span className="template-desc">Start with an empty page and add sections.</span>
              </Radio>
              {TEMPLATES.map((t) => {
                const doc = previews[t.id];
                return (
                  <Radio key={t.id} value={t.id} className="template-card">
                    {doc ? <TemplatePreview doc={doc} /> : null}
                    <span className="template-name">{t.name}</span>
                    <span className="template-desc">{t.description}</span>
                    <span className="template-meta">
                      {t.pages.length} {t.pages.length === 1 ? "page" : "pages"}
                    </span>
                  </Radio>
                );
              })}
            </div>
          </RadioGroup>
        </div>
        {choice === BLANK ? (
          <RadioGroup value={kind} onChange={(v) => setKind(v as Kind)} className="field">
            <RacLabel className="field-label">Kind</RacLabel>
            <div className="row" style={{ marginTop: 4 }}>
              {(["website", "ui", "graphic"] as const).map((k) => (
                <Radio key={k} value={k} className="btn" style={{ cursor: "default" }}>
                  {({ isSelected }) => (
                    <span
                      style={{
                        color: isSelected ? "var(--accent)" : undefined,
                        fontWeight: isSelected ? 600 : 500,
                      }}
                    >
                      {KIND_LABEL[k]}
                    </span>
                  )}
                </Radio>
              ))}
            </div>
          </RadioGroup>
        ) : null}
        {error ? (
          <div className="notice" role="alert">
            {error}
          </div>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim() || busy}>
            Create project
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
