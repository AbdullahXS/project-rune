/** Opens the room where RAW photos are developed. The room itself loads on first use. */
import type { Settings } from "@rune/raw";
import { lazy, Suspense } from "react";
import { createStore, useStore } from "zustand";
import { Region } from "../engine/Region.tsx";

export const developRoom = createStore<{
  assetId: string | null;
  /** Settings copied from a photo, for others. */
  copied: Settings | null;
}>(() => ({ assetId: null, copied: null }));

const DevelopRoom = lazy(() => import("./DevelopRoom.tsx"));

export function DevelopMount() {
  const assetId = useStore(developRoom, (s) => s.assetId);
  if (!assetId) return null;
  return (
    <Region name="Develop" key={assetId}>
      <Suspense fallback={null}>
        <DevelopRoom assetId={assetId} onOpen={(id) => developRoom.setState({ assetId: id })} />
      </Suspense>
    </Region>
  );
}
