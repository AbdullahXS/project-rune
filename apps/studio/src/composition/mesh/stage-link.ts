import type { SceneFrame } from "@rune/motion";
import type { Renderer } from "@rune/render";
import { useSyncExternalStore } from "react";
import type { Session } from "../session.ts";

/** The renderer of the stage, for panels that ask it about an object. Set by the stage. */
export interface StageLink {
  renderer: Pick<Renderer, "meshOf" | "modifierProblems" | "boxOf" | "meet">;
  /** What a scene layer shows now. */
  scene(layerId: string): SceneFrame | null;
}
const links = new WeakMap<Session, StageLink>();
export const linkStage = (session: Session, link: StageLink) => links.set(session, link);
export const stageLink = (session: Session) => links.get(session) ?? null;

/** How often something the stage waited for has arrived, by session, and who wants to hear it. */
const loads = new WeakMap<Session, number>();
const listeners = new Set<() => void>();
export function stageLoaded(session: Session) {
  loads.set(session, (loads.get(session) ?? 0) + 1);
  for (const tell of listeners) tell();
}
const listen = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};
/** The same, for panels whose answers change once models or the solids library are loaded. */
export function useStageLink(session: Session): StageLink | null {
  useSyncExternalStore(listen, () => loads.get(session) ?? 0);
  return stageLink(session);
}
