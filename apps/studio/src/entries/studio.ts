/** What the studio track adds to the shared places. Shapes and rules: types.ts. */
import { Languages, Play, Replace } from "lucide-react";
import { lazy } from "react";
import { beginsElsewhere } from "../editor/prototype.ts";
import type { TrackEntry } from "./types.ts";

export const studio: TrackEntry = {
  panels: [
    {
      id: "languages",
      title: "Languages",
      icon: Languages,
      full: true,
      quiet: true,
      Component: lazy(async () => ({
        default: (await import("../editor/languages/LanguagesPanel.tsx")).LanguagesPanel,
      })),
    },
    {
      id: "replace",
      title: "Find and replace",
      icon: Replace,
      full: true,
      film: true,
      quiet: true,
      Component: lazy(async () => ({
        default: (await import("../editor/replace/ReplacePanel.tsx")).ReplacePanel,
      })),
    },
  ],
  commands: [
    {
      id: "languages",
      label: "Languages…",
      icon: Languages,
      menu: "edit",
      group: "Edit",
      run: (store) => store.getState().openPanel("languages"),
    },
    {
      id: "replace",
      label: "Find and replace…",
      icon: Replace,
      hint: "Ctrl+F",
      menu: "edit",
      group: "Edit",
      in: "both",
      run: (store) => store.getState().openPanel("replace"),
    },
    {
      id: "preview-here",
      label: "Preview this screen",
      icon: Play,
      menu: "view",
      group: "View",
      shown: (store) => beginsElsewhere(store.getState().doc, store.getState().activePageId),
      run: (store) => store.getState().present(store.getState().activePageId),
    },
  ],
};
