import { ArrowLeftRight, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import {
  SelectionIndicator,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { IconAction } from "../editor/controls/index.tsx";
import { setNames, useNames } from "../workspaces/arrangement.ts";
import "../workspaces/marks.css";
import { InkField } from "./fields.tsx";
import { usePhotoSession, useView } from "./session.ts";
import { TOOLS, type ToolId } from "./tools.ts";
import "./tool-column.css";

export function ToolColumn({ onTool }: { onTool: (tool: ToolId) => void }) {
  const session = usePhotoSession();
  const tool = useView((v) => v.tool);
  const front = useView((v) => v.front);
  const back = useView((v) => v.back);
  const lost = useView((v) => v.lost);
  const names = useNames();
  return (
    <aside
      className="panel panel-left ph-tools"
      aria-label="Tools"
      data-wide={names ? "" : undefined}
    >
      <ToggleButtonGroup
        aria-label="Tool"
        orientation="vertical"
        selectionMode="single"
        disallowEmptySelection
        isDisabled={lost}
        selectedKeys={[tool]}
        onSelectionChange={(keys) => {
          const next = [...keys][0];
          if (next !== undefined) onTool(String(next) as ToolId);
        }}
        className="ph-tool-list"
      >
        {TOOLS.map((group) => (
          <div key={group[0]?.id} className="ph-tool-group">
            {group.map((t) => (
              <TooltipTrigger key={t.id} delay={300} closeDelay={0} isDisabled={names}>
                <ToggleButton
                  id={t.id}
                  className="ph-tool hued"
                  data-hue={t.hue}
                  aria-label={t.label}
                  aria-keyshortcuts={t.key.toUpperCase()}
                >
                  <SelectionIndicator className="ph-marker" />
                  <t.icon size={20} strokeWidth={1.5} aria-hidden />
                  <span>{t.label}</span>
                  <kbd aria-hidden>{t.key.toUpperCase()}</kbd>
                </ToggleButton>
                <Tooltip className="tooltip" placement="right" offset={8}>
                  {t.label} <span className="tooltip-key">{t.key.toUpperCase()}</span>
                </Tooltip>
              </TooltipTrigger>
            ))}
          </div>
        ))}
      </ToggleButtonGroup>
      <div className="ph-inks">
        <InkField
          label="Colour"
          value={front}
          onChange={(c) => session.view.setState({ front: c })}
        />
        <InkField
          label="Second colour"
          value={back}
          onChange={(c) => session.view.setState({ back: c })}
        />
        <IconAction
          label="Swap colours"
          hint="X"
          icon={ArrowLeftRight}
          onPress={() => session.view.setState({ front: back, back: front })}
        />
        <span className="ph-fold">
          <IconAction
            label={names ? "Hide names" : "Show names"}
            icon={names ? PanelLeftClose : PanelLeftOpen}
            onPress={() => setNames(!names)}
          />
        </span>
      </div>
    </aside>
  );
}
