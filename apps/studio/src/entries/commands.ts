/** Commands of the entry files as the menu bar and the command menu need them. */
import type { EditorStore } from "../store/editor-store.ts";
import { entriesOf } from "./index.ts";
import type { EntryCommand } from "./types.ts";

export interface ReadyCommand {
  command: EntryCommand;
  disabled: boolean;
  checked?: boolean;
  run(): void;
}

/** What is listed now, in the order of the files. */
export function commandsNow(
  store: EditorStore,
  which: (command: EntryCommand) => boolean = () => true,
): ReadyCommand[] {
  const s = store.getState();
  // The photo and the shape editor have commands of their own.
  const place = s.compositionId ? "film" : s.vectorAssetId || s.photoAssetId ? null : "page";
  return entriesOf("commands")
    .filter((c) => which(c) && (c.shown?.(store) ?? true))
    .map((command) => {
      const where = command.in ?? "page";
      const reachable = where === "both" || where === place;
      const checked = command.checked?.(store);
      return {
        command,
        disabled: !reachable || !(command.enabled?.(store) ?? true),
        ...(checked !== undefined && { checked }),
        run: () => command.run(store),
      };
    });
}
