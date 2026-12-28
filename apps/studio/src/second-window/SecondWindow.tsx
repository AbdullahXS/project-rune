/** What the editor adds for the second window: its bar, its preview, and coming back after a reload. */
import { Redo2, Undo2, X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { selectCanRedo, selectCanUndo } from "../store/editor-store.ts";
import { Button, IconButton } from "../ui/primitives.tsx";
import { workspaceOf } from "../workspaces/registry.ts";
import { Movable } from "./Movable.tsx";
import { Preview } from "./Preview.tsx";
import { ITEM_NAMES, ITEMS } from "./saved.ts";
import { arrive, closed, giveUp, openAgain, park, second, toggleItem } from "./window.ts";
import "./second-window.css";

let parking: ReturnType<typeof setTimeout> | undefined;

function Bar() {
  const store = useEditorStore();
  const items = useStore(second, (s) => s.items);
  const composing = useEditor((s) => Boolean(s.compositionId));
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  return (
    <header className="aside-bar">
      <span className="project-title">{useEditor((s) => s.doc.meta.name)}</span>
      <IconButton icon={Undo2} label="Undo" isDisabled={!canUndo} onPress={store.getState().undo} />
      <IconButton icon={Redo2} label="Redo" isDisabled={!canRedo} onPress={store.getState().redo} />
      <fieldset className="aside-items" aria-label="In this window">
        {ITEMS.filter((i) => i !== "timeline" || composing).map((item) => (
          <button
            key={item}
            type="button"
            className="aside-item"
            aria-pressed={items.includes(item)}
            onClick={() => toggleItem(item)}
          >
            {ITEM_NAMES[item]}
          </button>
        ))}
      </fieldset>
      <IconButton icon={X} label="Bring back" onPress={closed} />
    </header>
  );
}

export function SecondWindow() {
  const workspace = useEditor((s) => workspaceOf(s.doc).id);
  const bar = useStore(second, (s) => s.slots?.layers.parentElement?.previousElementSibling);
  const blocked = useStore(second, (s) => s.blocked);
  useEffect(() => arrive(workspace), [workspace]);
  useEffect(() => {
    clearTimeout(parking);
    // On the way down, so that a field still being typed in is committed before the project is saved.
    window.addEventListener("pagehide", park, true);
    return () => {
      window.removeEventListener("pagehide", park, true);
      // Not at once: React mounts again straight away in some cases, and the window should stay.
      parking = setTimeout(park, 0);
    };
  }, []);
  return (
    <>
      {bar ? createPortal(<Bar />, bar) : null}
      <Movable item="preview">
        <PreviewIfMoved />
      </Movable>
      {blocked ? (
        <div className="aside-blocked" role="alert">
          <span>Second window blocked</span>
          <Button variant="primary" onPress={openAgain}>
            Open
          </Button>
          <IconButton icon={X} label="Dismiss" onPress={giveUp} />
        </div>
      ) : null}
    </>
  );
}

function PreviewIfMoved() {
  const moved = useStore(second, (s) => Boolean(s.win) && s.items.includes("preview"));
  return moved ? <Preview /> : null;
}
