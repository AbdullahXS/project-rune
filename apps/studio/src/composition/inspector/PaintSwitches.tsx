import type { Composition, LayerOf } from "@rune/document";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, Toggle } from "./parts.tsx";

export function PaintSwitches({
  comp,
  layer,
}: {
  comp: Composition;
  layer: LayerOf<"shape"> | LayerOf<"text">;
}) {
  const session = useSession();
  return (
    <>
      <Line label="Use fill">
        <Toggle
          label="Use fill"
          value={layer.props.fill !== null}
          onChange={(v) =>
            session.run([setOp(comp, layer.id, "props.fill", v ? { v: "#ffffff" } : null)], "Fill")
          }
          disabled={layer.locked}
        />
      </Line>
      <Line label="Use stroke">
        <Toggle
          label="Use stroke"
          value={layer.props.stroke !== null}
          onChange={(v) =>
            session.run(
              [
                setOp(comp, layer.id, "props.stroke", v ? { v: "#ffffff" } : null),
                ...(v ? [setOp(comp, layer.id, "props.strokeWidth", { v: 8 })] : []),
              ],
              "Stroke",
            )
          }
          disabled={layer.locked}
        />
      </Line>
    </>
  );
}
