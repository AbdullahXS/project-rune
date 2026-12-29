import type { Composition, LayerOf, Scene, SceneObject, SceneObjectType } from "@rune/document";
import {
  Box,
  Camera,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  Lightbulb,
  Lock,
  type LucideIcon,
  PenTool,
  Plus,
  RectangleHorizontal,
  Rotate3d,
  Trash2,
  Type,
  Unlock,
  Waypoints,
} from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useSession, useView } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Section, Select } from "../inspector/parts.tsx";
import {
  type Content,
  type Drop,
  duplicateObjects,
  groupObjects,
  LIGHT_NAMES,
  LIGHTS,
  placeObjects,
  removeObjects,
  SHAPE_NAMES,
  SHAPES,
  selectionRoots,
} from "./build.ts";
import { insert3d, SceneFileDialog } from "./SceneInsert.tsx";

/** The objects of a scene as a tree: pick, rename, hide, lock, reorder and nest. */

const ICONS: Record<SceneObjectType, LucideIcon> = {
  group: Folder,
  text: Type,
  vector: PenTool,
  shape: Box,
  plane: RectangleHorizontal,
  model: Rotate3d,
  mesh: Waypoints,
  light: Lightbulb,
  camera: Camera,
};

const collapsed = new Set<string>();

interface Row {
  object: SceneObject;
  level: number;
  children: boolean;
}

function rowsOf(scene: Scene): Row[] {
  const inside = new Map<string, SceneObject[]>();
  for (const id of scene.objectOrder) {
    const o = scene.objects[id];
    if (!o) continue;
    const parent = o.parentId && scene.objects[o.parentId] ? o.parentId : "";
    const list = inside.get(parent);
    if (list) list.push(o);
    else inside.set(parent, [o]);
  }
  const rows: Row[] = [];
  const walk = (parent: string, level: number) => {
    for (const object of inside.get(parent) ?? []) {
      const children = inside.has(object.id);
      rows.push({ object, level, children });
      if (children && !collapsed.has(object.id)) walk(object.id, level + 1);
    }
  };
  walk("", 1);
  return rows;
}

export function ObjectList({
  comp,
  layer,
  scene,
}: {
  comp: Composition;
  layer: LayerOf<"scene">;
  scene: Scene;
}) {
  const session = useSession();
  const picked = useView((s) => s.objects);
  const [, redraw] = useState(0);
  const [focused, setFocused] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; where: Drop } | null>(null);
  const [dialog, setDialog] = useState<"logo" | "model" | null>(null);
  const elements = useRef(new Map<string, HTMLDivElement>());
  const anchor = useRef<string | null>(null);
  const dragged = useRef<string[]>([]);

  const rows = rowsOf(scene);
  const locked = Boolean(layer.locked);
  const primary = picked.at(-1);
  // Picked on the stage it is shown here too, without moving the rest of the panel.
  useEffect(() => {
    const row = elements.current.get(primary ?? "");
    const tree = row?.parentElement;
    if (!row || !tree) return;
    const top = row.offsetTop - tree.offsetTop;
    if (top < tree.scrollTop) tree.scrollTop = top;
    else if (top + row.offsetHeight > tree.scrollTop + tree.clientHeight) {
      tree.scrollTop = top + row.offsetHeight - tree.clientHeight;
    }
  }, [primary]);
  // One row is in the tab order: the focused one, or the primary pick, or the first.
  const stop = [focused, primary, rows[0]?.object.id].find((id) =>
    rows.some((r) => r.object.id === id),
  );

  const pick = (ids: string[]) => session.view.getState().set({ objects: ids, material: null });
  const focus = (id: string | undefined) => {
    if (!id) return;
    setFocused(id);
    elements.current.get(id)?.focus();
  };
  const range = (to: string) => {
    const ids = rows.map((r) => r.object.id);
    const from = ids.indexOf(anchor.current ?? to);
    const at = ids.indexOf(to);
    const part = ids.slice(Math.min(from < 0 ? at : from, at), Math.max(from, at) + 1);
    // The row reached last is the primary one.
    return [...part.filter((id) => id !== to), to];
  };
  const choose = (id: string, toggle: boolean, extend: boolean) => {
    if (extend) return pick(range(id));
    anchor.current = id;
    if (!toggle) return pick([id]);
    const now = session.view.getState().objects;
    pick(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  };

  const set = (o: SceneObject, path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, `object/${o.id}/${path}`, value)], label);
  const remove = (ids: readonly string[]) => {
    const ops = removeObjects(layer, scene, ids);
    if (!ops.length || session.run(ops, "Delete objects")) return;
    const left = rows.filter((r) => !ids.includes(r.object.id));
    const at = rows.findIndex((r) => ids.includes(r.object.id));
    const next = left[Math.min(at, left.length - 1)]?.object.id;
    pick([]);
    focus(next);
  };
  const duplicate = () => {
    const made = duplicateObjects(layer, scene, session.view.getState().objects);
    if (made.ops.length && !session.run(made.ops, "Duplicate objects")) pick(made.ids);
  };
  const group = () => {
    const made = groupObjects(layer, scene, session.view.getState().objects);
    if (made.problem) session.view.getState().set({ notice: made.problem });
    else if (made.id && !session.run(made.ops, "Group objects")) pick([made.id]);
  };
  const fold = (id: string, closed: boolean) => {
    if (closed) collapsed.add(id);
    else collapsed.delete(id);
    redraw((n) => n + 1);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>, row: Row) => {
    // Keys of the buttons and the name field inside a row are theirs.
    if (e.target !== e.currentTarget) {
      // But these must not reach the layer behind the list.
      if (/^(Arrow|Delete|Backspace)/.test(e.key)) e.preventDefault();
      return;
    }
    const { object } = row;
    const at = rows.findIndex((r) => r.object.id === object.id);
    const mod = e.ctrlKey || e.metaKey;
    const move = (to: number) => {
      const id = rows[Math.max(0, Math.min(rows.length - 1, to))]?.object.id;
      if (!id) return;
      focus(id);
      if (!mod) choose(id, false, e.shiftKey);
    };
    const key = e.key.toLowerCase();
    if (key === "arrowdown") move(at + 1);
    else if (key === "arrowup") move(at - 1);
    else if (key === "home") move(0);
    else if (key === "end") move(rows.length - 1);
    else if (key === "arrowright") {
      if (row.children && collapsed.has(object.id)) fold(object.id, false);
      else if (row.children) move(at + 1);
    } else if (key === "arrowleft") {
      if (row.children && !collapsed.has(object.id)) fold(object.id, true);
      else if (object.parentId) move(rows.findIndex((r) => r.object.id === object.parentId));
    } else if (key === " ") choose(object.id, mod, e.shiftKey);
    else if (key === "enter" || key === "f2") {
      if (!locked && !object.locked) setRenaming(object.id);
    } else if (key === "delete" || key === "backspace") {
      remove(picked.includes(object.id) ? picked : [object.id]);
    } else if (mod && key === "a") pick(rows.map((r) => r.object.id));
    else if (mod && key === "d") duplicate();
    else if (mod && key === "g") group();
    else if (key === "escape" && picked.length) pick([]);
    else return;
    // The workspace's own keys must not act on the layer as well.
    e.preventDefault();
    e.stopPropagation();
  };

  const dropAt = (e: DragEvent, object: SceneObject): Drop => {
    const box = e.currentTarget.getBoundingClientRect();
    const share = box.height ? (e.clientY - box.top) / box.height : 0.5;
    if (object.type !== "group") return share < 0.5 ? "before" : "after";
    return share < 0.25 ? "before" : share > 0.75 ? "after" : "inside";
  };
  const land = (target: string | null, where: Drop) => {
    setDrop(null);
    const ops = placeObjects(layer, scene, dragged.current, target, where);
    dragged.current = [];
    if (!ops.length || session.run(ops, "Move objects")) return;
    if (target && where === "inside") fold(target, false);
  };

  const inRow = (e: MouseEvent) => e.stopPropagation();
  const names = rows.filter((r) => r.object.type === "camera").map((r) => r.object);
  const roots = selectionRoots(scene, picked);
  const canGroup = roots.length > 0 && roots.every((o) => !o.locked);

  const add = (id: string, label: string, content: Content, Icon: LucideIcon) => (
    <MenuItem key={id} id={id} icon={Icon} onAction={() => insert3d(session, content, layer.id)}>
      {label}
    </MenuItem>
  );

  return (
    <Section
      label="Objects"
      title="Objects"
      actions={
        <>
          <IconButton
            icon={Copy}
            label="Duplicate objects"
            isDisabled={locked || !roots.length}
            onPress={duplicate}
          />
          <IconButton
            icon={FolderPlus}
            label="Group objects"
            isDisabled={locked || !canGroup}
            onPress={group}
          />
          <IconButton
            icon={Trash2}
            label="Delete objects"
            isDisabled={locked || !roots.some((o) => !o.locked)}
            onPress={() => remove(picked)}
          />
          <Menu
            trigger={
              <RacButton className="btn btn-icon" aria-label="Add object" isDisabled={locked}>
                <Plus size={16} strokeWidth={1.5} aria-hidden />
              </RacButton>
            }
          >
            {add("text", "Text", { type: "text" }, Type)}
            {SHAPES.map((shape) => add(shape, SHAPE_NAMES[shape], { type: "shape", shape }, Box))}
            {add("plane", "Plane", { type: "plane" }, RectangleHorizontal)}
            <MenuItem id="logo" icon={PenTool} onAction={() => setDialog("logo")}>
              Logo…
            </MenuItem>
            <MenuItem id="model" icon={Rotate3d} onAction={() => setDialog("model")}>
              Model…
            </MenuItem>
            {LIGHTS.map((light) =>
              add(light, LIGHT_NAMES[light], { type: "light", light }, Lightbulb),
            )}
            {add("camera", "Camera", { type: "camera" }, Camera)}
            {add("group", "Group", { type: "group" }, Folder)}
          </Menu>
        </>
      }
    >
      <div
        role="tree"
        aria-label="Objects"
        aria-multiselectable
        className="sc-tree"
        onDragOver={(e) => {
          if (dragged.current.length) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragged.current.length) land(null, "after");
        }}
      >
        {rows.map((row) => {
          const { object, level, children } = row;
          const Icon = ICONS[object.type];
          const frozen = locked || Boolean(object.locked);
          return (
            <div
              key={object.id}
              ref={(el) => {
                if (el) elements.current.set(object.id, el);
                else elements.current.delete(object.id);
              }}
              role="treeitem"
              aria-label={object.name}
              aria-level={level}
              aria-selected={picked.includes(object.id)}
              aria-expanded={children ? !collapsed.has(object.id) : undefined}
              tabIndex={object.id === stop ? 0 : -1}
              className="sc-row"
              style={{ paddingLeft: (level - 1) * 12 + 2 }}
              data-primary={object.id === primary || undefined}
              data-off={object.hidden || undefined}
              data-drop={drop?.id === object.id ? drop.where : undefined}
              draggable={!frozen && renaming !== object.id}
              onClick={(e) => {
                focus(object.id);
                choose(object.id, e.ctrlKey || e.metaKey, e.shiftKey);
              }}
              onDoubleClick={() => !frozen && setRenaming(object.id)}
              onFocus={() => setFocused(object.id)}
              onKeyDown={(e) => onKey(e, row)}
              onDragStart={(e) => {
                dragged.current = picked.includes(object.id) ? [...picked] : [object.id];
                e.dataTransfer?.setData("text/plain", object.name);
              }}
              onDragEnd={() => {
                dragged.current = [];
                setDrop(null);
              }}
              onDragOver={(e) => {
                if (!dragged.current.length || dragged.current.includes(object.id)) return;
                e.preventDefault();
                e.stopPropagation();
                const where = dropAt(e, object);
                if (drop?.id !== object.id || drop.where !== where) {
                  setDrop({ id: object.id, where });
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                land(object.id, dropAt(e, object));
              }}
            >
              {children ? (
                <button
                  type="button"
                  className="sc-fold"
                  tabIndex={-1}
                  aria-label={`${collapsed.has(object.id) ? "Open" : "Close"} ${object.name}`}
                  onClick={(e) => {
                    inRow(e);
                    fold(object.id, !collapsed.has(object.id));
                  }}
                >
                  <ChevronRight size={12} aria-hidden />
                </button>
              ) : (
                <span className="sc-fold" />
              )}
              <Icon size={14} strokeWidth={1.5} className="sc-icon" aria-hidden />
              {renaming === object.id ? (
                <input
                  className="input sc-name"
                  aria-label={`Name of ${object.name}`}
                  defaultValue={object.name}
                  maxLength={120}
                  // biome-ignore lint/a11y/noAutofocus: opened by Enter or a double click to type in.
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  onClick={inRow}
                  onDoubleClick={inRow}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key !== "Enter" && e.key !== "Escape") return;
                    e.preventDefault();
                    if (e.key === "Escape") e.currentTarget.value = object.name;
                    focus(object.id);
                  }}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    setRenaming(null);
                    if (name && name !== object.name) set(object, "name", name, "Rename object");
                  }}
                />
              ) : (
                <span className="sc-label">{object.name}</span>
              )}
              <button
                type="button"
                className="sc-switch"
                tabIndex={object.id === stop ? 0 : -1}
                aria-label={`Lock ${object.name}`}
                aria-pressed={Boolean(object.locked)}
                disabled={locked}
                onClick={(e) => {
                  inRow(e);
                  set(object, "locked", object.locked ? undefined : true, "Lock object");
                }}
              >
                {object.locked ? <Lock size={12} aria-hidden /> : <Unlock size={12} aria-hidden />}
              </button>
              <button
                type="button"
                className="sc-switch"
                tabIndex={object.id === stop ? 0 : -1}
                aria-label={`Show ${object.name}`}
                aria-pressed={!object.hidden}
                disabled={locked}
                onClick={(e) => {
                  inRow(e);
                  set(object, "hidden", object.hidden ? undefined : true, "Show object");
                }}
              >
                {object.hidden ? <EyeOff size={12} aria-hidden /> : <Eye size={12} aria-hidden />}
              </button>
            </div>
          );
        })}
      </div>
      <Select
        label="Camera"
        name="Scene camera"
        value={layer.props.cameraId ?? ""}
        options={[["", "Standard"], ...names.map((o) => [o.id, o.name] as const)]}
        onChange={(id) =>
          session.run([setOp(comp, layer.id, "props.cameraId", id || undefined)], "Camera")
        }
        disabled={locked}
      />
      {dialog ? (
        <SceneFileDialog kind={dialog} into={layer.id} onClose={() => setDialog(null)} />
      ) : null}
    </Section>
  );
}
