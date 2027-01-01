import type { CaptionCue, Composition, Layer, RuneDocument } from "@rune/document";
import { writeSubtitles } from "@rune/motion";
import { saveExport } from "../../exports/save.ts";
import { nextName } from "../edits.ts";
import type { Session } from "../session.ts";
import { type CaptionLayer, captionLayer, cuesForFile } from "./captions.ts";

/** A subtitle layer above everything, picked. `cues` may come from a file or from speech. */
export function addCaptions(s: Session, cues: readonly CaptionCue[] = []): string | null {
  const comp = s.comp();
  const layer = captionLayer(comp, cues);
  layer.name = nextName(comp, layer.name);
  const error = s.run(
    [{ type: "layer.add", params: { compositionId: comp.id, layers: [layer as Layer] } }],
    "Add subtitles",
  );
  if (!error) s.view.getState().selectLayers([layer.id]);
  return error;
}

/** Subtitles as a file beside the film, for players and video sites. */
export async function saveSubtitles(
  doc: RuneDocument,
  comp: Composition,
  layer: CaptionLayer,
  format: "srt" | "vtt",
) {
  const { language } = layer.props;
  const words = writeSubtitles(cuesForFile(comp, layer), format, language);
  // Players expect UTF-8; without the mark some still read .srt in an old code page.
  const blob = new Blob([format === "srt" ? "\ufeff" : "", words], { type: "text/plain" });
  const name = `${comp.name}${language ? `.${language}` : ""}.${format}`;
  await saveExport(blob, name.replace(/[\\/:*?"<>|]/g, "-"), { doc, parts: [comp.id] });
}
