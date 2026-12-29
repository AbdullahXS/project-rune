/** Who made it, what is allowed, until when, and the proof of it: for one asset or for several. */
import type { Asset } from "@rune/document";
import { FileCheck, Upload, X } from "lucide-react";
import { useId, useState } from "react";
import { Form as RacForm } from "react-aria-components";
import { sizeText } from "../assets/kinds.ts";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { Button, Dialog, IconButton } from "../ui/primitives.tsx";
import {
  COMMON,
  type CreditChange,
  changeOf,
  type Field,
  formOf,
  problemWith,
} from "./credit-change.ts";
import { PROOF_ACCEPT, readProof } from "./proof.ts";
import "../assets/assets.css";

export function LicenceDialog({
  assets,
  onSave,
  onClose,
}: {
  assets: readonly Asset[];
  /** Returns why it was refused, or null. */
  onSave: (change: CreditChange) => string | null | Promise<string | null>;
  onClose: () => void;
}) {
  const [before] = useState(() => formOf(assets));
  const [form, setForm] = useState(before);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useId();
  const wrong = problemWith(form);
  const change = changeOf(before, form);

  const field = (name: Field, label: string, more: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="lic-field">
      <span>{label}</span>
      <input
        className="input"
        value={form[name] ?? ""}
        placeholder={form[name] === null ? "Different" : ""}
        aria-invalid={wrong[name] ? true : undefined}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
        {...more}
      />
      {wrong[name] ? <small className="field-error">{wrong[name]}</small> : null}
    </label>
  );

  const addProof = async () => {
    const file = await getPlatform().files.open(PROOF_ACCEPT);
    if (!file) return;
    setBusy(true);
    try {
      const result = await readProof(file);
      setProblem(result.ok ? null : result.message);
      if (result.ok) setForm((f) => ({ ...f, proof: result.proof }));
    } catch (error) {
      setProblem(reportError(error, "licence proof").message);
    } finally {
      setBusy(false);
    }
  };
  const { proof } = form;
  return (
    <Dialog
      title={assets.length === 1 ? "Licence" : `Licence of ${assets.length}`}
      isOpen
      onOpenChange={(open) => !open && onClose()}
    >
      <RacForm
        className="lic-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!change) return onClose();
          setBusy(true);
          const refused = await onSave(change);
          setBusy(false);
          setProblem(refused);
          if (!refused) onClose();
        }}
      >
        {field("license", "Licence", { list, maxLength: 200, autoFocus: true })}
        <datalist id={list}>
          {COMMON.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        {field("author", "Author", { maxLength: 200 })}
        {field("sourceUrl", "Source", { type: "url", maxLength: 2048, inputMode: "url" })}
        {field("until", "Ends", { type: "date" })}
        <label className="lic-field">
          <span>Note</span>
          <textarea
            className="input"
            rows={2}
            maxLength={2000}
            value={form.note ?? ""}
            placeholder={form.note === null ? "Different" : ""}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </label>
        {/* biome-ignore lint/a11y/useSemanticElements: one line, not a fieldset */}
        <div className="lic-field" role="group" aria-label="Proof">
          <span>Proof</span>
          {proof && proof !== "mixed" ? (
            <span className="lic-proof">
              <FileCheck size={15} strokeWidth={1.5} aria-hidden />
              <button
                type="button"
                className="lic-open"
                onClick={async () => {
                  const blob = await getPlatform().blobs.getFile(proof.sha256);
                  if (blob) await getPlatform().files.save(blob, proof.name);
                  else setProblem(`${proof.name} is not on this device.`);
                }}
                title="Save a copy"
              >
                {proof.name}
              </button>
              <small>{sizeText(proof.bytes)}</small>
              <IconButton
                icon={X}
                label="Remove proof"
                onPress={() => setForm({ ...form, proof: null })}
              />
            </span>
          ) : (
            <Button isDisabled={busy} onPress={() => void addProof()}>
              <Upload size={14} strokeWidth={1.5} aria-hidden />
              {proof === "mixed" ? "Different. One for all" : "Add file"}
            </Button>
          )}
        </div>
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button
            variant="primary"
            type="submit"
            isDisabled={busy || !change || Object.keys(wrong).length > 0}
          >
            Save
          </Button>
        </div>
      </RacForm>
    </Dialog>
  );
}
