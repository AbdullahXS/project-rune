/** What the material track adds to the shared places. Shapes and rules: types.ts. */
import { Blocks, Smartphone } from "lucide-react";
import { lazy } from "react";
import type { TrackEntry } from "./types.ts";

export const material: TrackEntry = {
  panels: [
    {
      id: "mockups",
      title: "Mock-ups",
      icon: Smartphone,
      full: true,
      Component: lazy(() => import("../stock/mockups/MockupPanel.tsx")),
    },
    {
      id: "film-parts",
      title: "Parts",
      icon: Blocks,
      full: true,
      film: true,
      Component: lazy(() => import("../stock/parts/PartsPanel.tsx")),
    },
  ],
  marks: [
    {
      // Draws nothing: while a film is open, the designs on its mock-ups follow their pages.
      id: "mockups",
      watch: ({ store, compositionId }) => {
        let stop: (() => void) | undefined;
        let live = true;
        void import("../stock/mockups/watch.ts").then(({ followPages }) => {
          if (live) stop = followPages(store, compositionId);
        });
        return () => {
          live = false;
          stop?.();
        };
      },
    },
  ],
};
