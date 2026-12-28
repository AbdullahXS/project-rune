/** Gives these settings to other RAW photos of the project, as far as chosen. */
import { copyGroups, GROUPS, type Group, NEUTRAL, type Settings } from "@rune/raw";
import { useRef, useState } from "react";
import type { EditorStore } from "../store/editor-store.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { makeStorage, openAsset, putBack, type RawAsset } from "./raw-asset.ts";

const NAMES: Record<Group, string> = {
  light: "Light",
  balance: "White balance",
  curve: "Curve",
  colour: "Colour",
  detail: "Detail",
  lens: "Lens",
};

function Choices<T extends string>({
  title,
  all,
  chosen,
  onChange,
}: {
  title: string;
  all: [T, string][];
  chosen: ReadonlySet<T>;
  onChange: (next: Set<T>) => void;
}) {
  return (
    <fieldset className="rw-choices">
      <legend>{title}</legend>
      {all.map(([id, name]) => (
        <label key={id}>
          <input
            type="checkbox"
            checked={chosen.has(id)}
            onChange={(e) => {
              const next = new Set(chosen);
              if (e.target.checked) next.add(id);
              else next.delete(id);
              onChange(next);
            }}
          />
          {name}
        </label>
      ))}
    </fieldset>
  );
}

export function ApplyDialog({
  store,
  settings,
  others,
  onClose,
}: {
  store: EditorStore;
  settings: Settings;
  others: RawAsset[];
  onClose: () => void;
}) {
  const [photos, setPhotos] = useState<ReadonlySet<string>>(new Set(others.map((a) => a.id)));
  const [groups, setGroups] = useState<ReadonlySet<Group>>(
    // Noise and lens belong to each photo's own light and glass.
    new Set<Group>(["light", "balance", "curve", "colour"]),
  );
  const [done, setDone] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const stop = useRef<AbortController | null>(null);
  const close = () => {
    stop.current?.abort();
    onClose();
  };
  const apply = async () => {
    const control = new AbortController();
    stop.current = control;
    const changes: Parameters<typeof putBack>[1] = [];
    const problems: string[] = [];
    const chosen = others.filter((a) => photos.has(a.id));
    for (const [i, asset] of chosen.entries()) {
      setDone(i / chosen.length);
      // One at a time: each needs a few hundred megabytes while it is open.
      try {
        const next = copyGroups(settings, { ...NEUTRAL, ...asset.raw.settings }, [...groups]);
        const { session } = await openAsset(asset);
        try {
          const { size } = asset.raw;
          const storage = await makeStorage(session, next, size, { signal: control.signal });
          changes.push({ assetId: asset.id, storage, settings: next, size });
        } finally {
          session.close();
        }
      } catch (e) {
        if (control.signal.aborted) return;
        problems.push(
          `${asset.name}: ${e instanceof Error ? e.message : "could not be developed."}`,
        );
      }
      if (control.signal.aborted) return;
    }
    const failed = changes.length > 0 ? await putBack(store, changes) : null;
    if (failed) problems.push(failed);
    setDone(null);
    setErrors(problems);
    if (problems.length === 0) onClose();
  };
  return (
    <Dialog title="Apply to other photos" isOpen onOpenChange={(open) => !open && close()}>
      <div className="rw-form">
        <Choices
          title="Settings"
          all={(Object.keys(GROUPS) as Group[]).map((g) => [g, NAMES[g]])}
          chosen={groups}
          onChange={setGroups}
        />
        <Choices
          title="Photos"
          all={others.map((a) => [a.id, a.name])}
          chosen={photos}
          onChange={setPhotos}
        />
        {done !== null ? (
          <progress value={done} max={1} aria-label="Developing" className="rw-progress" />
        ) : null}
        {errors.map((e) => (
          <p role="alert" key={e}>
            {e}
          </p>
        ))}
        <div className="rw-form-end">
          <Button onPress={close}>Cancel</Button>
          <Button
            variant="primary"
            isDisabled={done !== null || photos.size === 0 || groups.size === 0}
            onPress={() => void apply()}
          >
            Apply
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
