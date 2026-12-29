/** Layers from the top down, with what each one shows, and what can be done with them. */
import {
  Blend,
  Contrast,
  CopyPlus,
  CornerLeftDown,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  Layers,
  Plus,
  Trash2,
  Type,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconAction, PanelSection } from "../editor/controls/index.tsx";
import { MaskIcon } from "./MaskIcon.tsx";
import type { LayerInfo } from "./protocol.ts";
import { usePhotoSession, useView } from "./session.ts";

function Thumb({ of, label }: { of: string; label: string }) {
  const picture = useView((v) => v.thumbs.get(of));
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !picture) return;
    el.width = picture.width;
    el.height = picture.height;
    el.getContext("2d")?.drawImage(picture, 0, 0);
  }, [picture]);
  return <canvas ref={canvas} role="img" aria-label={label} />;
}

type Drop = { id: string; where: "above" | "below" | "into" };

export function LayersPanel() {
  const session = usePhotoSession();
  const { client } = session;
  const photo = useView((v) => v.photo);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const dragged = useRef<string | null>(null);
  if (!photo) return null;
  const { layers, active, target } = photo;
  const now = layers.find((l) => l.id === active);
  const parents = new Map(layers.map((l) => [l.id, l.parent]));
  const hidden = (l: LayerInfo) => {
    for (let p = l.parent; p; p = parents.get(p) ?? null) if (closed.has(p)) return true;
    return false;
  };
  const inside = (id: string, of: string) => {
    for (let p: string | null = id; p; p = parents.get(p) ?? null) if (p === of) return true;
    return false;
  };
  const place = (id: string, to: Drop) => {
    const l = layers.find((o) => o.id === to.id);
    if (!l || inside(to.id, id)) return;
    if (to.where === "into") {
      client.send("move", id, to.id, l.children ?? 0);
      return;
    }
    // Shown from the top, stored from the bottom.
    const list = layers.filter((o) => o.parent === l.parent).reverse();
    const at = list.indexOf(l);
    client.send("move", id, l.parent, to.where === "above" ? at + 1 : at);
  };
  /** One place up or down among its neighbours. */
  const step = (l: LayerInfo, by: 1 | -1) => {
    const list = layers.filter((o) => o.parent === l.parent).reverse();
    const at = list.indexOf(l);
    if (list[at + by]) client.send("move", l.id, l.parent, by > 0 ? at + 2 : at - 1);
  };
  return (
    <PanelSection
      id="photo-layers"
      title="Layers"
      actions={
        <>
          <IconAction
            label="New layer"
            icon={Plus}
            hint="Ctrl+Shift+N"
            onPress={() => client.send("addLayer")}
          />
          <IconAction label="New group" icon={FolderPlus} onPress={() => client.send("addGroup")} />
          <IconAction
            label={now?.mask ? "Delete mask" : "Add mask"}
            icon={MaskIcon}
            isDisabled={!now}
            onPress={() =>
              now?.mask
                ? client.send("removeMask", false)
                : client.send("addMask", photo.selected ? "selection" : "show")
            }
          />
          <IconAction
            label="Duplicate layer"
            icon={CopyPlus}
            hint="Ctrl+J"
            isDisabled={!now}
            onPress={() => client.send("duplicate", active)}
          />
          <IconAction
            label="Delete layer"
            icon={Trash2}
            isDisabled={!now}
            onPress={() => client.send("removeLayers", [active])}
          />
        </>
      }
    >
      <ul className="ph-layers" aria-label="Layers">
        {layers
          .filter((l) => !hidden(l))
          .map((l) => (
            <li
              key={l.id}
              className="ph-layer"
              data-on={l.id === active ? "" : undefined}
              data-off={l.visible ? undefined : ""}
              data-drop={drop?.id === l.id ? drop.where : undefined}
              style={{ paddingLeft: 4 + l.depth * 14 }}
              draggable={naming !== l.id}
              onDragStart={(e) => {
                dragged.current = l.id;
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", l.name);
              }}
              onDragEnd={() => {
                dragged.current = null;
                setDrop(null);
              }}
              onDragOver={(e) => {
                const id = dragged.current;
                if (!id || inside(l.id, id)) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const at = (e.clientY - r.top) / r.height;
                const where =
                  l.kind === "group" && at > 0.3 && at < 0.7
                    ? "into"
                    : at < 0.5
                      ? "above"
                      : "below";
                if (drop?.id !== l.id || drop.where !== where) setDrop({ id: l.id, where });
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged.current && drop) place(dragged.current, drop);
                setDrop(null);
              }}
            >
              <IconAction
                label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`}
                icon={l.visible ? Eye : EyeOff}
                onPress={() =>
                  client.send(
                    "setLayer",
                    l.id,
                    { visible: !l.visible },
                    l.visible ? "Hide layer" : "Show layer",
                  )
                }
              />
              {l.clipped ? (
                <CornerLeftDown
                  size={12}
                  className="ph-clip"
                  aria-label="Clipped to the layer below"
                />
              ) : null}
              <button
                type="button"
                className="ph-layer-main"
                aria-current={l.id === active}
                aria-expanded={l.kind === "group" ? !closed.has(l.id) : undefined}
                onClick={() => client.send("choose", l.id, "pixels")}
                onDoubleClick={() => {
                  if (l.nested) void session.attempt(client.job("enter", l.id));
                  else if (l.kind !== "group") setNaming(l.id);
                  else {
                    const next = new Set(closed);
                    if (!next.delete(l.id)) next.add(l.id);
                    setClosed(next);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "F2") setNaming(l.id);
                  else if (e.altKey && e.key === "ArrowUp") step(l, 1);
                  else if (e.altKey && e.key === "ArrowDown") step(l, -1);
                  else return;
                  e.preventDefault();
                }}
              >
                <span
                  className="ph-thumb"
                  data-on={l.id === active && target === "pixels" && l.mask ? "" : undefined}
                >
                  {l.kind === "pixels" ? (
                    <Thumb of={`${l.id}/pixels`} label="" />
                  ) : l.kind === "group" ? (
                    <Folder size={16} strokeWidth={1.5} aria-hidden />
                  ) : (
                    <Contrast size={16} strokeWidth={1.5} aria-hidden />
                  )}
                </span>
                {naming === l.id ? null : <span className="ph-layer-name">{l.name}</span>}
                {l.words ? (
                  <Type size={12} strokeWidth={1.5} aria-label="Text" />
                ) : l.nested ? (
                  <Layers size={12} strokeWidth={1.5} aria-label="Has a picture inside" />
                ) : null}
                {l.filters?.some((f) => f.on) ? (
                  <Blend size={12} strokeWidth={1.5} aria-label="Has filters" />
                ) : null}
              </button>
              {naming === l.id ? (
                <input
                  className="ph-rename"
                  aria-label="Layer name"
                  defaultValue={l.name}
                  // biome-ignore lint/a11y/noAutofocus: the person asked to rename it
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") {
                      e.currentTarget.value = l.name;
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={(e) => {
                    const name = e.currentTarget.value.trim().slice(0, 120);
                    setNaming(null);
                    if (name && name !== l.name)
                      client.send("setLayer", l.id, { name }, "Rename layer");
                  }}
                />
              ) : null}
              {l.mask ? (
                <button
                  type="button"
                  className="ph-thumb"
                  aria-label={`Mask of ${l.name}`}
                  aria-pressed={l.id === active && target === "mask"}
                  data-on={l.id === active && target === "mask" ? "" : undefined}
                  data-off={l.mask.on ? undefined : ""}
                  onClick={(e) => {
                    if (e.shiftKey) {
                      client.send("choose", l.id, "mask");
                      client.send("setMask", l.mask?.on ? "off" : "on");
                    } else client.send("choose", l.id, "mask");
                  }}
                >
                  <Thumb of={`${l.id}/mask`} label="" />
                </button>
              ) : null}
            </li>
          ))}
      </ul>
    </PanelSection>
  );
}
