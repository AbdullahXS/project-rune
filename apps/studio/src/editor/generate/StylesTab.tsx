/** Restyle the project: see it beside the original, apply as one step, take it back. */
import type { RuneDocument } from "@rune/document";
import { STYLES } from "@rune/engine/styles";
import { Shuffle, Undo2 } from "lucide-react";
import { useState } from "react";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Compare } from "./Compare.tsx";
import { docKey } from "./keys.ts";
import { Progress } from "./Progress.tsx";
import { useJob } from "./use-job.ts";

export default function StylesTab() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const [styleId, setStyle] = useState("");
  const [seed, setSeed] = useState(0);
  const [mode, setMode] = useState<"auto" | "light" | "dark">("auto");
  const [scope, setScope] = useState<"all" | "frame">("all");
  const [applied, setApplied] = useState<RuneDocument | null>(null);
  const choice = {
    styleId,
    seed,
    mode: mode === "auto" ? undefined : mode,
    pageIds: scope === "frame" ? [pageId] : undefined,
  };
  const justApplied = applied === doc;
  const job = useJob<"style">(
    styleId && !justApplied ? `style:${docKey(doc)}:${JSON.stringify(choice)}` : null,
    () => ({ type: "style", doc, choice }),
  );
  const styled = job.result;
  const apply = () => {
    if (!styled) return;
    const style = STYLES.find((s) => s.id === styleId);
    if (store.getState().dispatch(styled.operations, { label: `${style?.name} style` }).ok) {
      setApplied(store.getState().doc);
    }
  };
  return (
    <div className="gen-styles">
      <fieldset className="gen-chips">
        <legend className="sr-only">Style</legend>
        {STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={styleId === s.id}
            onClick={() => {
              setStyle(s.id);
              setApplied(null);
            }}
          >
            {s.name}
          </button>
        ))}
      </fieldset>
      {styleId ? (
        <>
          <Segmented
            label="Ground"
            value={mode}
            onChange={(v) => {
              setMode(v);
              setApplied(null);
            }}
            options={[
              { id: "auto", label: "Auto" },
              { id: "light", label: "Light" },
              { id: "dark", label: "Dark" },
            ]}
          />
          {doc.pageOrder.length > 1 ? (
            <Segmented
              label="Apply to"
              value={scope}
              onChange={(v) => {
                setScope(v);
                setApplied(null);
              }}
              options={[
                { id: "all", label: "All frames" },
                { id: "frame", label: "This frame" },
              ]}
            />
          ) : null}
          <Progress job={job} />
          {styled && !justApplied ? (
            <Compare
              sides={[
                { label: "Now", doc, pageId },
                { label: "Styled", doc: styled.preview, pageId },
              ]}
            />
          ) : null}
          <div className="row">
            {justApplied ? (
              <Button
                onPress={() => {
                  store.getState().undo();
                  setApplied(null);
                }}
              >
                <Undo2 size={14} aria-hidden /> Revert
              </Button>
            ) : (
              <>
                <Button
                  onPress={() => {
                    setSeed((s) => s + 1);
                    setApplied(null);
                  }}
                >
                  <Shuffle size={14} aria-hidden /> Variation
                </Button>
                <Button variant="primary" onPress={apply} isDisabled={!styled}>
                  Apply
                </Button>
              </>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
