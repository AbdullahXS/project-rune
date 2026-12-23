/** What an edit lands on: the screen size, the state, and what differs there. */
import { Monitor, Smartphone, Tablet, X } from "lucide-react";
import type { Viewport } from "../../store/editor-store.ts";
import { IconAction, PopoverButton } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Differences, useDifferences } from "./panels/Differences.tsx";
import { useStyleCtx } from "./style-context.tsx";
import { resolveTarget, TARGET_LABEL } from "./style-target.ts";

const SCREENS = [
  ["desktop", Monitor],
  ["tablet", Tablet],
  ["mobile", Smartphone],
] as const satisfies readonly (readonly [Viewport, unknown])[];

export function TargetBar() {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const { viewport, target, state, nodes } = ctx;
  // Only responsive pages have screen sizes.
  const sizes = useEditor((s) => !s.componentId && !s.doc.pages[s.activePageId]?.artboard);
  const size = resolveTarget(viewport, null);
  const changed = useDifferences(size).length;
  if (!sizes && !state)
    return (
      <span className="sr-only" data-testid="style-target">
        {TARGET_LABEL[target]}
      </span>
    );
  return (
    <fieldset
      className="tb"
      aria-label="Style target"
      data-special={target === "base" ? undefined : ""}
    >
      {sizes ? (
        <div className="tb-sizes">
          {SCREENS.map(([id, Icon]) => {
            const bucket = resolveTarget(id, null);
            const own = bucket !== "base" && nodes.some((n) => n.style[bucket]);
            return (
              <button
                key={id}
                type="button"
                aria-label={`Edit ${TARGET_LABEL[bucket].toLowerCase()}${own ? ", has changes" : ""}`}
                aria-pressed={id === viewport}
                data-own={own ? "" : undefined}
                onClick={() => store.getState().setViewport(id)}
              >
                <Icon size={14} strokeWidth={1.5} aria-hidden />
              </button>
            );
          })}
        </div>
      ) : null}
      <strong data-testid="style-target">{TARGET_LABEL[target]}</strong>
      {state ? (
        <IconAction label="Back to normal" icon={X} onPress={() => ctx.editState(null)} />
      ) : size !== "base" && changed > 0 ? (
        <PopoverButton
          label={`${changed} changed on ${TARGET_LABEL[size].toLowerCase()}`}
          className="tb-count"
          button={`${changed} changed`}
        >
          <Differences target={size} />
        </PopoverButton>
      ) : null}
    </fieldset>
  );
}
