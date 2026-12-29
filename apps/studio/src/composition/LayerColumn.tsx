/** The layers this kind of work needs most, one press each. The rest is under "Add". */
import {
  AudioLines,
  Box,
  Circle,
  Film,
  Image,
  type LucideIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Rotate3d,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Square,
  Type,
} from "lucide-react";
import { Button, ToggleButton, Tooltip, TooltipTrigger } from "react-aria-components";
import { useEditor } from "../editor/store-context.tsx";
import { usePhone } from "../touch/media.ts";
import { setNames, useNames } from "../workspaces/arrangement.ts";
import { workspaceOf } from "../workspaces/registry.ts";
import { type LayerId, SETUPS, setupOf } from "../workspaces/setup.ts";
import { useWorkspaceView, workspaceView } from "../workspaces/view-state.ts";
import { useLayers } from "./InsertMenu.tsx";
import "../workspaces/marks.css";
import "../editor/canvas/tool-column.css";

const LAYERS: Record<LayerId, [string, LucideIcon, string]> = {
  text: ["Text", Type, "text"],
  rect: ["Rectangle", Square, "draw"],
  ellipse: ["Ellipse", Circle, "draw"],
  image: ["Picture", Image, "media"],
  vector: ["Drawing", PenTool, "draw"],
  video: ["Footage", Film, "media"],
  audio: ["Sound", AudioLines, "media"],
  particles: ["Particles", Sparkles, "motion"],
  text3d: ["3D text", Type, "motion"],
  shape3d: ["3D box", Box, "motion"],
  logo3d: ["3D logo", PenTool, "motion"],
  model3d: ["3D model", Rotate3d, "motion"],
  adjustment: ["Adjustment", SlidersHorizontal, "paint"],
};

export function LayerColumn() {
  const workspace = useEditor((s) => workspaceOf(s.doc).id);
  const { add, dialogs } = useLayers();
  const phone = usePhone();
  const names = useNames() && !phone;
  const safe = useWorkspaceView((v) => v.safe);
  const layers = setupOf(workspace).layers ?? SETUPS.motion.layers ?? [];
  const tip = (label: string) => (
    <Tooltip className="tooltip" placement="right" offset={8}>
      {label}
    </Tooltip>
  );
  const hide = names ? "Hide names" : "Show names";
  const Fold = names ? PanelLeftClose : PanelLeftOpen;
  return (
    <div className="toolbar-wrap" data-names={names ? "" : undefined}>
      <div
        className="toolbar"
        role="toolbar"
        aria-label="Layer tools"
        aria-orientation={phone ? "horizontal" : "vertical"}
      >
        <div className="tool-set">
          {layers.map((id) => {
            const [label, Icon, hue] = LAYERS[id];
            return (
              <TooltipTrigger key={id} delay={300} closeDelay={0}>
                <Button
                  className="tool hued"
                  data-hue={hue}
                  aria-label={`Add ${label.replace(/^[A-Z][a-z]/, (s) => s.toLowerCase())}`}
                  onPress={add[id]}
                >
                  <Icon size={20} strokeWidth={1.5} aria-hidden />
                  <span className="tool-name">{label}</span>
                </Button>
                {tip(`Add ${label.replace(/^[A-Z][a-z]/, (s) => s.toLowerCase())}`)}
              </TooltipTrigger>
            );
          })}
        </div>
        <span className="toolbar-gap" />
        <div className="tool-set tool-rest">
          <TooltipTrigger delay={300} closeDelay={0}>
            <ToggleButton
              className="tool tool-switch hued"
              data-hue="arrange"
              aria-label="Safe areas"
              isSelected={safe}
              onChange={(on) => workspaceView.setState({ safe: on })}
            >
              <ScanLine size={20} strokeWidth={1.5} aria-hidden />
              <span className="tool-name">Safe areas</span>
            </ToggleButton>
            {tip("Safe areas")}
          </TooltipTrigger>
          {phone ? null : (
            <TooltipTrigger delay={300} closeDelay={0}>
              <Button className="tool" aria-label={hide} onPress={() => setNames(!names)}>
                <Fold size={20} strokeWidth={1.5} aria-hidden />
                <span className="tool-name">{hide}</span>
              </Button>
              {tip(hide)}
            </TooltipTrigger>
          )}
        </div>
      </div>
      {dialogs}
    </div>
  );
}
