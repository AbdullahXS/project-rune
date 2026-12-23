/**
 * Mount point for areas outside the editor, e.g. the business area under `#/b/...`.
 * Each entry owns a hash prefix and renders everything under it.
 */
import type { ComponentType } from "react";

export interface ExtraRoute {
  /** Hash prefix, for example `#/b/`. */
  prefix: string;
  Component: ComponentType<{ path: string }>;
}

export const EXTRA_ROUTES: ExtraRoute[] = [];
