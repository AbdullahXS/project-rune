/** What the output track adds to the shared places. Shapes and rules: types.ts. */
import { Printer } from "lucide-react";
import { lazy } from "react";
import type { TrackEntry } from "./types.ts";

export const output: TrackEntry = {
  panels: [
    {
      id: "print-preview",
      title: "Print preview",
      icon: Printer,
      full: true,
      quiet: true,
      Component: lazy(() => import("../editor/export/PrintPreview.tsx")),
    },
  ],
  commands: [
    {
      id: "print-preview",
      label: "Print preview",
      icon: Printer,
      menu: "file",
      group: "Export",
      run: (store) => store.getState().openPanel("print-preview"),
    },
  ],
};
