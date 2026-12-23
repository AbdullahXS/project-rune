/**
 * The place of the bar for text while it is being typed. The text tools put their formatting bar
 * here; the quick bar steps aside for it and it is placed, kept in view and hidden the same way.
 */
import type { ComponentType } from "react";

export type TextBar = ComponentType<{ nodeId: string }>;
let bar: TextBar | null = null;

export const textBar = (): TextBar | null => bar;
export function setTextBar(component: TextBar | null): void {
  bar = component;
}
