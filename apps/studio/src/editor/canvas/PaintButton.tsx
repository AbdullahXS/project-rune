/** A swatch that opens the project's colours, a hex field and the eyedropper. */
import { Pipette } from "lucide-react";
import { useState } from "react";
import {
  Dialog,
  DialogTrigger,
  Input,
  Popover,
  Button as RacButton,
  TextField,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { IconAction } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import type { Paint } from "./live-shape.ts";
import { cssPaint } from "./tool-state.ts";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function PaintButton({
  label,
  value,
  shown,
  outline = false,
  onChange,
}: {
  label: string;
  /** Null: nothing painted, or the elements differ. */
  value: Paint | null;
  /** What the canvas shows while nothing of its own is set. */
  shown?: string | undefined;
  /** Drawn as a ring, for strokes. */
  outline?: boolean;
  onChange: (paint: Paint) => void;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const css = cssPaint(doc, value) ?? shown;
  const empty = !css || css === "none" || css === "transparent";
  const [hex, setHex] = useState("");
  const typed = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim())?.[1];
  return (
    <DialogTrigger onOpenChange={(open) => open && setHex(css?.startsWith("#") ? css : "")}>
      <TooltipTrigger delay={400} closeDelay={0}>
        <RacButton className="paint-button" aria-label={label}>
          <span
            className="paint-dot"
            data-empty={empty ? "" : undefined}
            data-outline={outline ? "" : undefined}
            style={empty ? undefined : outline ? { borderColor: css } : { background: css }}
          />
        </RacButton>
        <Tooltip className="tooltip" offset={6}>
          {label}
        </Tooltip>
      </TooltipTrigger>
      <Popover className="pop paint-popover" placement="bottom" offset={8}>
        <Dialog aria-label={label}>
          {({ close }) => (
            <>
              <div className="paint-grid">
                <RacButton
                  className="paint-chip"
                  aria-label="None"
                  data-on={value === "none" ? "" : undefined}
                  onPress={() => onChange("none")}
                >
                  <span className="paint-dot" data-empty="" />
                </RacButton>
                {Object.entries(doc.dna.color).map(([key, c]) => {
                  const paint: Paint = { token: `color.${key}` };
                  return (
                    <RacButton
                      key={key}
                      className="paint-chip"
                      aria-label={key}
                      data-on={same(value, paint) ? "" : undefined}
                      onPress={() => onChange(paint)}
                    >
                      <span className="paint-dot" style={{ background: c.value }} />
                    </RacButton>
                  );
                })}
              </div>
              <form
                className="paint-hex"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (typed) onChange(`#${typed.toLowerCase()}`);
                }}
              >
                <TextField aria-label="Hex colour" value={hex} onChange={setHex}>
                  <Input
                    className="input"
                    placeholder="#000000"
                    spellCheck={false}
                    aria-invalid={hex !== "" && !typed ? true : undefined}
                  />
                </TextField>
                <IconAction
                  label="Eyedropper"
                  hint="E"
                  icon={Pipette}
                  onPress={() => {
                    store.getState().setTool("eyedropper");
                    close();
                  }}
                />
              </form>
            </>
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
