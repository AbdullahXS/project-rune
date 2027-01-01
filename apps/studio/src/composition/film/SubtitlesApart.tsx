import type { Composition, RuneDocument } from "@rune/document";
import { saveSubtitles } from "./caption-actions.ts";

/** Says in the export which subtitles are not in the picture, and saves them beside it. */
export function SubtitlesApart({
  doc,
  comp,
  disabled,
}: {
  doc: RuneDocument;
  comp: Composition;
  disabled: boolean;
}) {
  return Object.values(comp.layers).map((layer) =>
    layer.type === "captions" && !layer.props.burn && !layer.hidden && layer.props.cues.length ? (
      <p key={layer.id} className="comp-loses">
        <span>{layer.name} not in the picture.</span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void saveSubtitles(doc, comp, layer, "srt")}
        >
          Save as .srt
        </button>
      </p>
    ) : null,
  );
}
