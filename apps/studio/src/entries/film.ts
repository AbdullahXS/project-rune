/** What the film track adds to the shared places. Shapes and rules: types.ts. */
import { Rewind, Snowflake, SplitSquareHorizontal } from "lucide-react";
import { openSession } from "../composition/open-session.ts";
import type { EntryCommand, TrackEntry } from "./types.ts";

type Action = keyof typeof import("../composition/film/SpeedSection.tsx")["speedActions"];

/** The clip picked last, when it is one that has a speed. */
function clip(): string | null {
  const session = openSession();
  const id = session?.view.getState().layers.at(-1);
  const layer = id ? session?.comp().layers[id] : undefined;
  const plays = layer?.type === "video" || layer?.type === "audio" || layer?.type === "comp";
  return plays && !layer.locked ? layer.id : null;
}

const speed = (id: Action, label: string, icon: EntryCommand["icon"]): EntryCommand => ({
  id: `film-speed-${id}`,
  label,
  icon,
  in: "film",
  group: "Film",
  enabled: () => clip() !== null,
  run() {
    const [session, layer] = [openSession(), clip()];
    if (!session || !layer) return;
    void import("../composition/film/SpeedSection.tsx").then((m) =>
      m.speedActions[id](session, layer),
    );
  },
});

export const film: TrackEntry = {
  commands: [
    speed("freeze", "Freeze frame", Snowflake),
    speed("split", "Split speed at playhead", SplitSquareHorizontal),
    speed("reverse", "Reverse clip", Rewind),
  ],
};
