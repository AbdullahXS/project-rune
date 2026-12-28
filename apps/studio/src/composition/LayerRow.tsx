import { type Composition, LAYER_BLEND_MODES, type Layer, MATTE_MODES } from "@rune/document";
import {
  AudioLines,
  Box as BoxIcon,
  Captions,
  ChevronRight,
  Circle,
  Crosshair,
  Eye,
  EyeOff,
  Film,
  Flame,
  Image,
  Lock,
  LockOpen,
  PenTool,
  Rotate3d,
  SlidersHorizontal,
  Sparkles,
  Square,
  Type,
} from "lucide-react";
import { type KeyboardEvent, memo, type PointerEvent as ReactPointerEvent, useState } from "react";
import { useSession } from "./context.tsx";
import { setOp } from "./edits.ts";
import { layersTopDown } from "./properties.ts";

const ICONS = {
  shape: Square,
  text: Type,
  image: Image,
  vector: PenTool,
  comp: BoxIcon,
  scene: Rotate3d,
  particles: Sparkles,
  fluid: Flame,
  video: Film,
  audio: AudioLines,
  captions: Captions,
  adjustment: SlidersHorizontal,
  null: Crosshair,
} as const;

export const blendName = (mode: string) =>
  `${mode[0]?.toUpperCase()}${mode.slice(1).replaceAll("-", " ")}`;

export const MATTE_NAMES: Record<(typeof MATTE_MODES)[number], string> = {
  alpha: "Alpha",
  "alpha-inverted": "Alpha inverted",
  luma: "Luma",
  "luma-inverted": "Luma inverted",
};

/** Layers that may be followed or used as a matte without going in a circle. */
export function linkable(comp: Composition, layer: Layer, by: "parent" | "matte"): Layer[] {
  const next = (l: Layer) => (by === "parent" ? l.parentId : l.matte?.layerId);
  return layersTopDown(comp).filter((other) => {
    if (other.id === layer.id) return false;
    const seen = new Set<string>();
    let at: string | undefined = next(other);
    while (at && !seen.has(at)) {
      if (at === layer.id) return false;
      seen.add(at);
      const l: Layer | undefined = comp.layers[at];
      at = l && next(l);
    }
    return true;
  });
}

/** Parent, blend mode and matte menus: the same in the timeline and the inspector. */
export function LinkSelects({ layer }: { layer: Layer }) {
  const session = useSession();
  const comp = session.comp();
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);
  return (
    <>
      <select
        className="tl-select"
        aria-label={`${layer.name} blend mode`}
        value={layer.blend}
        disabled={layer.locked}
        onChange={(e) => set("blend", e.target.value, "Blend mode")}
      >
        {LAYER_BLEND_MODES.map((m) => (
          <option key={m} value={m}>
            {blendName(m)}
          </option>
        ))}
      </select>
      <select
        className="tl-select"
        aria-label={`${layer.name} track matte`}
        value={layer.matte ? `${layer.matte.mode} ${layer.matte.layerId}` : ""}
        disabled={layer.locked}
        onChange={(e) => {
          const [mode, layerId] = e.target.value.split(" ");
          set("matte", layerId ? { layerId, mode } : undefined, "Track matte");
        }}
      >
        <option value="">No matte</option>
        {linkable(comp, layer, "matte").map((other) => (
          <optgroup key={other.id} label={other.name}>
            {MATTE_MODES.map((mode) => (
              <option key={mode} value={`${mode} ${other.id}`}>
                {`${MATTE_NAMES[mode]}: ${other.name}`}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <select
        className="tl-select"
        aria-label={`${layer.name} parent`}
        value={layer.parentId ?? ""}
        disabled={layer.locked}
        onChange={(e) => set("parentId", e.target.value || undefined, "Parent")}
      >
        <option value="">No parent</option>
        {linkable(comp, layer, "parent").map((other) => (
          <option key={other.id} value={other.id}>
            {other.name}
          </option>
        ))}
      </select>
    </>
  );
}

export const LayerHead = memo(function LayerHead({
  layer,
  number,
  open,
  selected,
  columns,
  onReorder,
}: {
  layer: Layer;
  number: number;
  open: boolean;
  selected: boolean;
  columns: boolean;
  onReorder(e: ReactPointerEvent, id: string): void;
}) {
  const session = useSession();
  const [renaming, setRenaming] = useState(false);
  const Icon =
    layer.type === "shape" && layer.props.shape === "ellipse" ? Circle : ICONS[layer.type];
  const flag = (key: "hidden" | "locked" | "solo", label: string) =>
    session.run([setOp(session.comp(), layer.id, key, layer[key] ? undefined : true)], label);

  const pick = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    const view = session.view.getState();
    view.set({ keys: [] });
    if (e.ctrlKey || e.metaKey) return view.toggleLayer(layer.id);
    if (e.shiftKey && view.layers.length) {
      const order = layersTopDown(session.comp()).map((l) => l.id);
      const from = order.indexOf(view.layers.at(-1) as string);
      const to = order.indexOf(layer.id);
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      const rest = view.layers.filter((id) => !range.includes(id));
      // The one clicked becomes the primary.
      return view.selectLayers([...rest, ...range.filter((id) => id !== layer.id), layer.id]);
    }
    if (!view.layers.includes(layer.id)) view.selectLayers([layer.id]);
    else view.selectLayers([...view.layers.filter((id) => id !== layer.id), layer.id]);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "F2") {
      e.preventDefault();
      return setRenaming(true);
    }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    if (e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const order = layersTopDown(session.comp()).map((l) => l.id);
    const next = order[order.indexOf(layer.id) + (e.key === "ArrowUp" ? -1 : 1)];
    if (!next) return;
    session.view.getState().selectLayers([next]);
    const list = e.currentTarget.closest(".tl-scroll");
    requestAnimationFrame(() =>
      list?.querySelector<HTMLElement>(`[data-layer-name="${next}"]`)?.focus(),
    );
  };

  return (
    <div className="tl-head" data-selected={selected || undefined}>
      <button
        type="button"
        className="tl-twirl"
        aria-expanded={open}
        aria-label={`${layer.name} properties`}
        onClick={() => session.view.getState().show(layer.id, open ? undefined : "all")}
      >
        <ChevronRight size={12} aria-hidden />
      </button>
      <button
        type="button"
        className="tl-flag"
        aria-label={`Show ${layer.name}`}
        aria-pressed={!layer.hidden}
        onClick={() => flag("hidden", "Visibility")}
      >
        {layer.hidden ? <EyeOff size={13} aria-hidden /> : <Eye size={13} aria-hidden />}
      </button>
      <button
        type="button"
        className="tl-flag tl-solo"
        aria-label={`Solo ${layer.name}`}
        aria-pressed={Boolean(layer.solo)}
        onClick={() => flag("solo", "Solo")}
      >
        <span aria-hidden />
      </button>
      <button
        type="button"
        className="tl-flag"
        aria-label={`Lock ${layer.name}`}
        aria-pressed={Boolean(layer.locked)}
        onClick={() => flag("locked", "Lock")}
      >
        {layer.locked ? <Lock size={13} aria-hidden /> : <LockOpen size={13} aria-hidden />}
      </button>
      <span className="tl-number">{number}</span>
      {renaming ? (
        <input
          className="input tl-rename"
          aria-label="Layer name"
          defaultValue={layer.name}
          maxLength={120}
          ref={(el) => el?.select()}
          onBlur={(e) => {
            const name = e.target.value.trim();
            setRenaming(false);
            if (name && name !== layer.name) {
              session.run([setOp(session.comp(), layer.id, "name", name)], "Rename layer");
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            else if (e.key === "Escape") {
              e.preventDefault();
              e.currentTarget.value = layer.name;
              e.currentTarget.blur();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="tl-name"
          data-layer-name={layer.id}
          aria-pressed={selected}
          onClick={pick}
          onDoubleClick={() => setRenaming(true)}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => onReorder(e, layer.id)}
        >
          <Icon size={13} aria-hidden />
          <span>{layer.name}</span>
        </button>
      )}
      {columns ? (
        <div className="tl-links">
          {layer.type === "audio" ? null : <LinkSelects layer={layer} />}
        </div>
      ) : null}
    </div>
  );
});
