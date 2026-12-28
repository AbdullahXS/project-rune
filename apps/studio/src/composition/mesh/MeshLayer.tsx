import type { Vec2 } from "@rune/document";
import { useStore } from "zustand";
import type { SceneStage } from "../scene/SceneOverlay.tsx";
import { LayoutView } from "./LayoutView.tsx";
import { MeshStage } from "./MeshStage.tsx";
import { meshState } from "./state.ts";

/** What mesh editing adds over the stage. */
export function MeshLayer({
  stage,
  ...rest
}: {
  stage: SceneStage | null;
  screen(p: Vec2): Vec2;
  width: number;
  height: number;
}) {
  return stage ? <Shown stage={stage} {...rest} /> : null;
}

function Shown(props: Parameters<typeof MeshStage>[0]) {
  const layout = useStore(meshState(props.stage.session), (s) => s.layout);
  return (
    <>
      <MeshStage {...props} />
      {layout ? <LayoutView /> : null}
    </>
  );
}
