import type { Layer } from "@rune/document";
import { BookmarkPlus, Ellipsis, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, Dialog, Menu, MenuItem } from "../../ui/primitives.tsx";
import { renderAssets } from "../assets.ts";
import { useComposition, useSession, useView } from "../context.tsx";
import { loadEngine } from "../engine.ts";
import { PanelTabs } from "../PanelTabs.tsx";
import type { KeyRef } from "../view-store.ts";
import { applyPreset, fits, isOwn, type Preset, presetKey } from "./apply.ts";
import { restingBox } from "./box.ts";
import { BUILTIN_PRESETS, MATTER_PRESETS, SCENE_PRESETS } from "./builtin/index.ts";
import { available } from "./capture.ts";
import { type OwnPreset, PRESET_EXTENSION, PRESET_FILE_LIMIT, parsePreset } from "./format.ts";
import { presetLibrary, useLibrary } from "./library.ts";
import { MATTER_LABEL } from "./matter-types.ts";
import { PresetTile } from "./PresetTile.tsx";
import { buildPreview } from "./preview.ts";
import { SaveDialog } from "./SaveDialog.tsx";
import { SCENE_KIND_LABELS, SCENE_KINDS, type SceneKind } from "./scene-types.ts";
import { presetFile, presetFileName } from "./storage.ts";
import { KIND_LABELS, PRESET_KINDS, type PresetKind } from "./types.ts";
import { usePreviews } from "./use-previews.ts";

type Kind = PresetKind | SceneKind | "matter";
type Filter = "all" | "favourites" | "own" | Kind;

// What a 3D layer is chosen for comes first there.
const KINDS: readonly Kind[] = [...SCENE_KINDS, ...PRESET_KINDS, "matter"];
const LABELS: Record<Kind, string> = {
  ...KIND_LABELS,
  ...SCENE_KIND_LABELS,
  matter: MATTER_LABEL,
};

type Ask = { kind: "save" } | { kind: "rename" | "delete"; name: string } | null;

export function PresetPanel() {
  const session = useSession();
  const { doc, comp } = useComposition();
  const selected = useView((s) => s.layers);
  const keys = useView((s) => s.keys);
  const layer = comp.layers[selected.at(-1) ?? ""];
  return (
    <aside className="panel panel-right comp-inspector pr-panel" aria-label="Presets">
      <PanelTabs />
      <Browser
        key={layer?.id ?? "none"}
        layer={layer}
        keys={keys}
        doc={doc}
        comp={comp}
        session={session}
      />
    </aside>
  );
}

function Browser({
  layer,
  keys,
  doc,
  comp,
  session,
}: {
  layer: Layer | undefined;
  keys: readonly KeyRef[];
  doc: ReturnType<typeof useComposition>["doc"];
  comp: ReturnType<typeof useComposition>["comp"];
  session: ReturnType<typeof useSession>;
}) {
  const own = useLibrary((l) => l.own);
  const favourites = useLibrary((l) => l.favourites);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [ask, setAsk] = useState<Ask>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const picked = useView((s) => s.objects);
  const previews = usePreviews();
  const busy = useRef(false);

  const fitting = useMemo(
    () =>
      layer
        ? [...own, ...SCENE_PRESETS, ...BUILTIN_PRESETS, ...MATTER_PRESETS].filter((p) =>
            fits(p, layer),
          )
        : [],
    [own, layer],
  );
  const needle = search.trim().toLowerCase();
  const shown = fitting.filter((p) => {
    if (filter === "favourites" && !favourites.includes(presetKey(p))) return false;
    if (filter === "own" && !isOwn(p)) return false;
    if (filter !== "all" && filter !== "favourites" && filter !== "own" && p.kind !== filter) {
      return false;
    }
    return !needle || `${p.name} ${LABELS[p.kind]}`.toLowerCase().includes(needle);
  });
  const groups = KINDS.flatMap((kind) => {
    const list = shown.filter((p) => p.kind === kind);
    return list.length ? [{ kind, list }] : [];
  });

  /** The layer as a picture depends on everything but the playhead. */
  const version = useMemo(
    () => ({ layer, picked, width: comp.width, height: comp.height, doc: doc.dna }),
    [layer, picked, comp.width, comp.height, doc.dna],
  );
  const box = useMemo(() => {
    let made: ReturnType<typeof restingBox> | null = null;
    return () => {
      made ??= loadEngine().then((engine) =>
        restingBox(
          engine,
          renderAssets(() => session.editor.getState().doc).font,
          session.editor.getState().doc,
          session.comp(),
          version.layer as Layer,
        ),
      );
      return made;
    };
  }, [version, session]);

  const preview = (preset: Preset) => async () => {
    if (!layer) return null;
    const size = await box();
    return buildPreview(session.editor.getState().doc, session.comp(), layer, size, preset, picked);
  };

  const apply = async (preset: Preset) => {
    if (!layer || busy.current) return;
    busy.current = true;
    try {
      const size = await box();
      const view = session.view.getState();
      const now = session.comp();
      const current = now.layers[layer.id];
      if (!current) return;
      view.play(false);
      const { ops, skipped } = applyPreset(preset, {
        doc: session.editor.getState().doc,
        comp: now,
        layer: current,
        time: view.time,
        box: size,
        objects: view.objects,
      });
      const refused = session.run(ops, `Apply ${preset.name}`);
      setProblem(refused ?? (skipped.length ? `${skipped.join(". ")}.` : null));
    } catch (error) {
      setProblem(reportError(error, "apply preset").message);
    } finally {
      busy.current = false;
    }
  };

  const importFile = async () => {
    setProblem(null);
    try {
      const file = await getPlatform().files.open([PRESET_EXTENSION]);
      if (!file) return;
      if (file.size > PRESET_FILE_LIMIT) return setProblem("This file is too large.");
      const parsed = parsePreset(await file.text());
      if (!parsed.ok) return setProblem(parsed.message);
      const refused = await presetLibrary().getState().add(parsed.preset);
      if (refused) return setProblem(refused);
      setFilter("own");
    } catch (error) {
      setProblem(reportError(error, "import preset").message);
    }
  };

  const exportOne = async (preset: OwnPreset) => {
    try {
      await getPlatform().files.save(presetFile(preset), presetFileName(preset.name));
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setProblem(reportError(error, "export preset").message);
      }
    }
  };

  const can = layer ? available(layer, keys) : null;
  const savable = Boolean(can && (can.animators || can.effects || can.shape || can.keys));

  return (
    <>
      <div className="pr-bar">
        <input
          className="input"
          type="search"
          aria-label="Search presets"
          placeholder="Search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input"
          aria-label="Category"
          value={filter}
          onChange={(e) => setFilter(e.target.value as Filter)}
        >
          <option value="all">All</option>
          <option value="favourites">Favourites</option>
          <option value="own">Mine</option>
          {KINDS.filter((k) => fitting.some((p) => p.kind === k)).map((k) => (
            <option key={k} value={k}>
              {LABELS[k]}
            </option>
          ))}
        </select>
        <Menu
          trigger={
            <RacButton className="btn btn-icon btn-small" aria-label="Preset actions">
              <Ellipsis size={14} aria-hidden />
            </RacButton>
          }
        >
          <MenuItem
            id="save"
            icon={BookmarkPlus}
            isDisabled={!savable}
            onAction={() => setAsk({ kind: "save" })}
          >
            Save as preset…
          </MenuItem>
          <MenuItem id="import" icon={Upload} onAction={() => void importFile()}>
            Import…
          </MenuItem>
        </Menu>
      </div>
      {problem ? (
        <p className="field-error pr-problem" role="alert">
          {problem}
        </p>
      ) : null}
      {!layer ? <p className="pr-empty">Select a layer</p> : null}
      {layer && !shown.length ? <p className="pr-empty">No presets</p> : null}
      {groups.map(({ kind, list }) => (
        <section key={kind} className="pr-group" aria-label={LABELS[kind]}>
          <h2 className="ci-title">{LABELS[kind]}</h2>
          <ul className="pr-grid">
            {list.map((p) => (
              <PresetTile
                key={presetKey(p)}
                name={p.name}
                previews={previews}
                preview={preview(p)}
                version={version}
                favourite={favourites.includes(presetKey(p))}
                disabled={Boolean(layer?.locked)}
                onApply={() => void apply(p)}
                onFavourite={() => presetLibrary().getState().toggleFavourite(presetKey(p))}
                own={
                  isOwn(p)
                    ? {
                        onRename: () => setAsk({ kind: "rename", name: p.name }),
                        onExport: () => void exportOne(p),
                        onDelete: () => setAsk({ kind: "delete", name: p.name }),
                      }
                    : undefined
                }
              />
            ))}
          </ul>
        </section>
      ))}
      {ask?.kind === "save" && layer ? (
        <SaveDialog
          comp={comp}
          layer={layer}
          selected={keys}
          onSave={(preset) => presetLibrary().getState().add(preset)}
          onClose={() => setAsk(null)}
        />
      ) : null}
      {ask && ask.kind !== "save" ? <NameDialog ask={ask} onClose={() => setAsk(null)} /> : null}
    </>
  );
}

function NameDialog({
  ask,
  onClose,
}: {
  ask: { kind: "rename" | "delete"; name: string };
  onClose: () => void;
}) {
  const [name, setName] = useState(ask.name);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = ask.kind === "delete";
  return (
    <Dialog
      title={remove ? "Delete preset" : "Rename preset"}
      isOpen
      onOpenChange={(o) => !o && onClose()}
    >
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const library = presetLibrary().getState();
          const refused = await (remove
            ? library.remove(ask.name)
            : library.rename(ask.name, name));
          if (refused) setProblem(refused);
          else onClose();
        }}
      >
        {remove ? (
          <p>{`“${ask.name}” cannot be brought back.`}</p>
        ) : (
          <input
            className="input"
            aria-label="Preset name"
            value={name}
            maxLength={80}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        )}
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant={remove ? "danger" : "primary"} type="submit" isDisabled={!name.trim()}>
            {remove ? "Delete" : "Rename"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
