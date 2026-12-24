/** Where Help appears. The guide and its screen load the first time they are asked for. */
import { lazy, Suspense, useEffect } from "react";
import { create } from "zustand";
import { Region } from "../engine/Region.tsx";

const HelpDialog = lazy(() => import("./HelpDialog.tsx"));

const useHelp = create(() => ({ open: false }));

export const openHelp = () => useHelp.setState({ open: true });
const closeHelp = () => useHelp.setState({ open: false });

export function HelpHost() {
  const open = useHelp((s) => s.open);
  // Leaving the screen closes it, so it does not come back by itself on the next one.
  useEffect(() => closeHelp, []);
  return open ? (
    <Region name="Help">
      <Suspense fallback={null}>
        <HelpDialog onClose={closeHelp} />
      </Suspense>
    </Region>
  ) : null;
}
