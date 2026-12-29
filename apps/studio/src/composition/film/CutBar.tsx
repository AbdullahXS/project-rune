import {
  ArrowLeftRight,
  BetweenVerticalStart,
  FoldHorizontal,
  GalleryHorizontal,
  type LucideIcon,
  MousePointer2,
  Scissors,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { split } from "../actions.ts";
import { useSession, useView } from "../context.tsx";
import { CUT_TOOLS, type CutTool, type Edge } from "./cut.ts";
import * as act from "./cut-actions.ts";
import { pickedCameras, syncCameras } from "./multicam-actions.ts";
import { canRamp } from "./ramp.ts";
import { speedActions } from "./SpeedSection.tsx";
import "./film.css";

const LOOK: Record<CutTool, { icon: LucideIcon; keys: string }> = {
  select: { icon: MousePointer2, keys: "V" },
  ripple: { icon: FoldHorizontal, keys: "Shift+B" },
  roll: { icon: ArrowLeftRight, keys: "Shift+N" },
  slip: { icon: GalleryHorizontal, keys: "Shift+Y" },
  slide: { icon: BetweenVerticalStart, keys: "Shift+U" },
};

/** Frames of the edit under way, or a number to type: +12, -3. */
function Amount() {
  const session = useSession();
  const by = useView((s) => s.cutBy);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.value = by === null ? "" : `${by > 0 ? "+" : ""}${by}`;
  }, [by]);
  const apply = () => {
    const el = ref.current;
    const frames = Number(el?.value.trim().replace(",", "."));
    if (el?.value.trim() && Number.isInteger(frames)) act.cutBy(session, frames, false);
    if (el) el.value = "";
  };
  return (
    <input
      ref={ref}
      className="input tl-frames"
      aria-label="Frames to move"
      placeholder="± frames"
      autoComplete="off"
      onKeyDown={(e) => {
        if (e.key === "Enter") apply();
        if (e.key === "Escape") {
          e.preventDefault();
          e.currentTarget.value = "";
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** The cutting tools in the timeline bar. */
export function CutBar() {
  const session = useSession();
  const tool = useView((s) => s.cut);
  const edge = useView((s) => s.cutEdge);
  const any = useView((s) => s.layers.length > 0);
  // Speeds are for one clip: the one picked last.
  const last = useView((s) => s.layers.at(-1));
  const clip = last && canRamp(session.comp().layers[last]) ? last : undefined;
  // How many of the picked clips could be cameras; counted again when the picking changes.
  useView((s) => s.layers);
  const two = pickedCameras(session).length;
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of buttons, not of form fields */}
      <div className="tl-cut" role="group" aria-label="Cutting tools">
        {CUT_TOOLS.map((id) => (
          <IconButton
            key={id}
            icon={LOOK[id].icon}
            label={act.CUT_LABELS[id]}
            shortcut={LOOK[id].keys}
            aria-pressed={tool === id}
            onPress={() => act.setTool(session, id)}
          />
        ))}
      </div>
      <Menu
        trigger={
          <RacButton className="btn btn-icon" aria-label="Cut">
            <Scissors size={16} strokeWidth={1.5} aria-hidden />
          </RacButton>
        }
      >
        <MenuItem id="split" hint="Ctrl+Shift+D" onAction={() => split(session)}>
          Split at playhead
        </MenuItem>
        <MenuItem
          id="freeze"
          isDisabled={!clip}
          onAction={() => clip && speedActions.freeze(session, clip)}
        >
          Freeze frame
        </MenuItem>
        <MenuItem
          id="speed"
          isDisabled={!clip}
          onAction={() => clip && speedActions.split(session, clip)}
        >
          Split speed at playhead
        </MenuItem>
        <MenuItem
          id="reverse"
          isDisabled={!clip}
          onAction={() => clip && speedActions.reverse(session, clip)}
        >
          Reverse clip
        </MenuItem>
        <MenuItem
          id="delete"
          hint="Shift+Del"
          isDisabled={!any}
          onAction={() => act.rippleRemove(session)}
        >
          Ripple delete
        </MenuItem>
        <MenuItem id="gap" hint="Shift+G" onAction={() => act.removeGap(session)}>
          Close gap
        </MenuItem>
        <MenuItem
          id="transition"
          hint="Shift+D"
          isDisabled={!any}
          onAction={() => act.addTransitions(session)}
        >
          Add transition
        </MenuItem>
        <MenuItem id="multicam" isDisabled={two < 2} onAction={() => void syncCameras(session)}>
          Sync cameras by sound
        </MenuItem>
        <MenuItem id="cameras" onAction={() => session.view.getState().set({ angles: true })}>
          Show cameras
        </MenuItem>
        <MenuItem id="length" onAction={() => act.trimComposition(session)}>
          End at last clip
        </MenuItem>
      </Menu>
      {tool === "ripple" || tool === "roll" ? (
        <Segmented<Edge>
          label="Edge"
          value={edge}
          onChange={(v) => act.setEdge(session, v)}
          options={[
            { id: "start", label: "Start" },
            { id: "end", label: "End" },
          ]}
        />
      ) : null}
      {tool === "select" ? null : <Amount />}
      <span className="sep" />
    </>
  );
}
