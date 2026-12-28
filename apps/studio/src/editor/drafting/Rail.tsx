/** The drawing tools with their names, down the left edge. */
import { ToggleButton, ToggleButtonGroup, Tooltip, TooltipTrigger } from "react-aria-components";
import { TOOL_GROUPS, type ToolId } from "./tool-list.ts";

export function Rail({ tool, onChange }: { tool: ToolId; onChange: (tool: ToolId) => void }) {
  return (
    <ToggleButtonGroup
      aria-label="Drawing tool"
      orientation="vertical"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[tool]}
      onSelectionChange={(keys) => {
        const next = [...keys][0];
        if (next !== undefined) onChange(String(next) as ToolId);
      }}
      className="dr-rail"
    >
      {TOOL_GROUPS.flatMap((group) =>
        group.tools.map((t, i) => (
          <TooltipTrigger key={t.id} delay={400} closeDelay={0}>
            <ToggleButton
              id={t.id}
              className="dr-tool"
              aria-label={t.label}
              data-first={i === 0 || undefined}
              style={{ "--hue": `var(--hue-${t.hue})` } as React.CSSProperties}
            >
              <t.icon size={16} strokeWidth={1.5} aria-hidden />
              <span>{t.label}</span>
            </ToggleButton>
            <Tooltip className="tooltip" placement="right" offset={6}>
              {t.label}
              <span className="tooltip-key">{t.key}</span>
            </Tooltip>
          </TooltipTrigger>
        )),
      )}
    </ToggleButtonGroup>
  );
}
