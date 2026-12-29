import type { Composition, Layer } from "@rune/document";
import { useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import type { KeyRef } from "../view-store.ts";
import { available, type Capture, capturePreset } from "./capture.ts";
import type { OwnPreset } from "./format.ts";
import { KIND_LABELS, PRESET_KINDS, type PresetKind } from "./types.ts";

const PARTS: [keyof Capture, string][] = [
  ["animators", "Animators"],
  ["effects", "Effects"],
  ["shape", "Operators"],
  ["keys", "Keys"],
];

function kindsFor(layer: Layer, take: Capture): PresetKind[] {
  const moving = take.keys || take.animators || take.effects;
  return PRESET_KINDS.filter((kind) => {
    if (kind === "text-in" || kind === "text-out") return layer.type === "text" && moving;
    if (kind === "layer-in" || kind === "layer-out") return layer.type !== "adjustment" && moving;
    if (kind === "shape") return take.shape;
    if (kind === "look") return take.effects;
    return true;
  });
}

export function SaveDialog({
  comp,
  layer,
  selected,
  onSave,
  onClose,
}: {
  comp: Composition;
  layer: Layer;
  selected: readonly KeyRef[];
  onSave: (preset: OwnPreset) => Promise<string | null>;
  onClose: () => void;
}) {
  const has = available(layer, selected);
  const chosenKeys = selected.some((k) => k.layerId === layer.id);
  const [take, setTake] = useState<Capture>(has);
  const [name, setName] = useState(layer.name.slice(0, 80));
  const [kind, setKind] = useState<PresetKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const kinds = kindsFor(layer, take);
  const guess: PresetKind =
    has.shape && take.shape
      ? "shape"
      : take.animators
        ? "text-in"
        : take.keys
          ? "layer-in"
          : "look";
  const chosen = kind && kinds.includes(kind) ? kind : kinds.includes(guess) ? guess : kinds[0];
  const nothing = !PARTS.some(([key]) => take[key]);

  const save = async () => {
    if (!name.trim() || !chosen) return;
    const made = capturePreset(comp, layer, { name: name.trim(), kind: chosen, take, selected });
    const refused = made.ok ? await onSave(made.preset) : made.message;
    if (refused) setProblem(refused);
    else onClose();
  };

  return (
    <Dialog title="Save preset" isOpen onOpenChange={(o) => !o && onClose()}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="comp-line">
          <span>Name</span>
          <input
            className="input"
            aria-label="Preset name"
            value={name}
            maxLength={80}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <fieldset className="pr-take">
          <legend className="sr-only">Include</legend>
          {PARTS.filter(([key]) => has[key]).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={take[key]}
                onChange={(e) => setTake({ ...take, [key]: e.target.checked })}
              />
              {key === "keys" && chosenKeys ? "Selected keys" : label}
            </label>
          ))}
        </fieldset>
        <label className="comp-line">
          <span>Kind</span>
          <select
            className="input"
            aria-label="Kind"
            value={chosen ?? ""}
            onChange={(e) => setKind(e.target.value as PresetKind)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim() || nothing || !chosen}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
