/** What the devices track adds to the shared places. Shapes and rules: types.ts. */
import { isTauri } from "@tauri-apps/api/core";
import { Archive, FileSymlink } from "lucide-react";
import { lazy } from "react";
import { getPlatform } from "../platform/index.ts";
import type { TrackEntry } from "./types.ts";

/** Only an app on a computer can keep a project in a file by itself. */
const keepsFiles = () => Boolean(getPlatform().projectFiles);
const PROJECT_FILE = "devices.project-file";

export const devices: TrackEntry = {
  start: [
    {
      id: "devices.backup",
      label: "Backup…",
      icon: Archive,
      small: true,
      Dialog: lazy(() => import("../features/backup/BackupDialog.tsx")),
    },
  ],
  panels: [
    {
      id: PROJECT_FILE,
      title: "Project file",
      Component: lazy(() => import("../features/desktop/ProjectFileDialog.tsx")),
      full: true,
      film: true,
      quiet: true,
    },
  ],
  commands: [
    {
      id: PROJECT_FILE,
      label: "Project file…",
      icon: FileSymlink,
      menu: "file",
      in: "both",
      shown: keepsFiles,
      run: (store) => store.getState().openPanel(PROJECT_FILE),
    },
  ],
  begin: [
    async () => {
      if (!isTauri()) return;
      const [{ followSignIn }, { api }] = await Promise.all([
        import("../api/films-from.ts"),
        import("../api/client.ts"),
      ]);
      followSignIn(api.session);
    },
    async () => {
      if (!keepsFiles()) return;
      const { projectFiles } = await import("../features/desktop/project-file.ts");
      projectFiles.begin();
    },
  ],
};
