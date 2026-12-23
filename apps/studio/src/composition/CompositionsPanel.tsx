import { Clapperboard, CopyPlus, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  Form,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
} from "react-aria-components";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { Button, Dialog, MenuItem, TextField } from "../ui/primitives.tsx";
import {
  addComposition,
  duplicateComposition,
  FRAME_RATES,
  nextCompositionName,
  removeComposition,
  renameComposition,
  SIZE_PRESETS,
} from "./composition-commands.ts";
import "./composition.css";

function NewComposition({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const all = useEditor((s) => s.doc.compositions);
  const [name, setName] = useState(() => nextCompositionName(all, "Composition"));
  const [width, setWidth] = useState("1920");
  const [height, setHeight] = useState("1080");
  const [fps, setFps] = useState("30");
  const [duration, setDuration] = useState("10");
  const [error, setError] = useState<string | null>(null);
  const preset = SIZE_PRESETS.find((p) => String(p.width) === width && String(p.height) === height);

  const create = () => {
    const size = { width: Number(width), height: Number(height) };
    const seconds = Number(duration);
    const valid = (n: number) => Number.isInteger(n) && n >= 16 && n <= 16384;
    if (!valid(size.width) || !valid(size.height)) {
      return setError("Width and height: whole numbers from 16 to 16384.");
    }
    if (!(seconds >= 0.1 && seconds <= 36000)) return setError("Duration: 0.1 to 36000 seconds.");
    const failed = addComposition(store, {
      name: name.trim() || "Composition",
      ...size,
      fps: Number(fps),
      duration: seconds,
    });
    if (failed) return setError(failed);
    onClose();
  };

  return (
    <Dialog title="New composition" isOpen onOpenChange={(o) => !o && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={120} />
        <fieldset className="comp-presets" aria-label="Size">
          {SIZE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset?.id === p.id}
              onClick={() => {
                setWidth(String(p.width));
                setHeight(String(p.height));
              }}
            >
              <span
                aria-hidden
                style={{ aspectRatio: `${p.width} / ${p.height}` }}
                data-tall={p.height > p.width || undefined}
              />
              {p.label}
            </button>
          ))}
        </fieldset>
        <div className="comp-grid-2">
          <TextField label="Width" value={width} onChange={setWidth} inputMode="numeric" />
          <TextField label="Height" value={height} onChange={setHeight} inputMode="numeric" />
          <label className="field">
            <span className="field-label">Frame rate</span>
            <select className="input" value={fps} onChange={(e) => setFps(e.target.value)}>
              {FRAME_RATES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <TextField label="Seconds" value={duration} onChange={setDuration} inputMode="decimal" />
        </div>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit">
            Create
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export function CompositionsPanel() {
  const store = useEditorStore();
  const all = useEditor((s) => s.doc.compositions);
  const openId = useEditor((s) => s.compositionId);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const list = Object.values(all ?? {});

  return (
    <section className="panel-section" aria-label="Compositions">
      <h2 className="panel-title">
        Compositions
        <RacButton
          className="btn btn-icon btn-small"
          aria-label="New composition"
          onPress={() => setAdding(true)}
        >
          <Plus size={14} aria-hidden />
        </RacButton>
      </h2>
      {list.length ? (
        <ul className="page-list">
          {list.map((comp) => (
            <li key={comp.id} className="page-row">
              {renaming === comp.id ? (
                <input
                  className="input"
                  aria-label="Composition name"
                  defaultValue={comp.name}
                  maxLength={120}
                  ref={(el) => el?.select()}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    setRenaming(null);
                    if (name && name !== comp.name) renameComposition(store, comp.id, name);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="list-item"
                  aria-current={comp.id === openId ? "page" : undefined}
                  onClick={() => store.getState().openComposition(comp.id)}
                  onDoubleClick={() => setRenaming(comp.id)}
                >
                  <Clapperboard size={14} strokeWidth={1.5} className="tree-icon" aria-hidden />
                  <span className="tree-label">{comp.name}</span>
                </button>
              )}
              <MenuTrigger>
                <RacButton className="tree-more" aria-label={`Actions for ${comp.name}`}>
                  <MoreHorizontal size={14} aria-hidden />
                </RacButton>
                <Popover placement="bottom end" offset={4}>
                  <RacMenu
                    className="menu"
                    onAction={(key) => {
                      setProblem(null);
                      if (key === "rename") setRenaming(comp.id);
                      else if (key === "duplicate") duplicateComposition(store, comp.id);
                      else if (key === "delete") setProblem(removeComposition(store, comp.id));
                    }}
                  >
                    <MenuItem id="rename" icon={Pencil}>
                      Rename
                    </MenuItem>
                    <MenuItem id="duplicate" icon={CopyPlus}>
                      Duplicate
                    </MenuItem>
                    <MenuItem id="delete" icon={Trash2}>
                      Delete
                    </MenuItem>
                  </RacMenu>
                </Popover>
              </MenuTrigger>
            </li>
          ))}
        </ul>
      ) : null}
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      {adding ? <NewComposition onClose={() => setAdding(false)} /> : null}
    </section>
  );
}
