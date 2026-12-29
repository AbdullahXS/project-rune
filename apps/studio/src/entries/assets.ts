/** What the assets track adds to the shared places. Shapes and rules: types.ts. */
import { Files, FolderArchive, LayoutTemplate, Library } from "lucide-react";
import { lazy } from "react";
import type { TrackEntry } from "./types.ts";

export const assets: TrackEntry = {
  screens: [{ prefix: "#/assets", Component: lazy(() => import("../assets/Screen.tsx")) }],
  start: [
    {
      id: "my-assets",
      label: "My assets",
      icon: Library,
      run: () => {
        window.location.hash = "#/assets";
      },
    },
  ],
  newProject: [
    {
      id: "mine",
      label: "Mine",
      icon: LayoutTemplate,
      Component: lazy(() => import("../assets/MineStart.tsx")),
    },
  ],
  insert: [
    { id: "mine", label: "Mine", Component: lazy(() => import("../assets/MineInsert.tsx")) },
  ],
  commands: [
    {
      id: "save-template",
      label: "Save as template",
      icon: LayoutTemplate,
      menu: "file",
      in: "both",
      run: (store) => store.getState().openPanel("save-template"),
    },
    {
      id: "my-assets",
      label: "My assets",
      icon: Library,
      menu: "insert",
      group: "Insert",
      in: "both",
      run: (store) => store.getState().openPanel("my-assets"),
    },
    {
      id: "hand-over",
      label: "Collect for hand-over",
      icon: FolderArchive,
      menu: "file",
      in: "both",
      run: (store) => store.getState().openPanel("hand-over"),
    },
    {
      id: "project-files",
      label: "Missing files and duplicates",
      icon: Files,
      menu: "file",
      in: "both",
      run: (store) => store.getState().openPanel("project-files"),
    },
  ],
  panels: [
    {
      id: "save-template",
      title: "Save as template",
      icon: LayoutTemplate,
      full: true,
      film: true,
      quiet: true,
      Component: lazy(() => import("../assets/SaveTemplate.tsx")),
    },
    {
      id: "hand-over",
      title: "Collect for hand-over",
      icon: FolderArchive,
      full: true,
      film: true,
      quiet: true,
      Component: lazy(() => import("../assets/HandOverDialog.tsx")),
    },
    {
      id: "project-files",
      title: "Files",
      icon: Files,
      full: true,
      film: true,
      quiet: true,
      Component: lazy(() => import("../editor/assets/FilesDialog.tsx")),
    },
    {
      id: "my-assets",
      title: "My assets",
      icon: Library,
      full: true,
      film: true,
      quiet: true,
      Component: lazy(() => import("../assets/TakeDialog.tsx")),
    },
  ],
};
