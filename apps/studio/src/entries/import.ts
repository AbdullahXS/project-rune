/** What the import track adds to the shared places. Shapes and rules: types.ts. */
import { FolderInput } from "lucide-react";
import type { TrackEntry } from "./types.ts";

export const imports: TrackEntry = {
  commands: [
    {
      id: "import-file",
      label: "Import file",
      icon: FolderInput,
      menu: "file",
      group: "File",
      run: (store) => {
        void (async () => {
          const [{ openFiles, PAGE_IMPORT }, { getPlatform }, { centrePlacement }, { getView }] =
            await Promise.all([
              import("../open/open-files.ts"),
              import("../platform/index.ts"),
              import("../editor/insert.ts"),
              import("../editor/canvas/view.ts"),
            ]);
          const file = await getPlatform().files.open(PAGE_IMPORT.accept);
          if (!file) return;
          const place = centrePlacement(store, "image");
          const problems = await openFiles([file], { store, place });
          if (problems.length > 0) getView(store)?.report(problems.join(" "));
        })();
      },
    },
  ],
};
