/**
 * Mount point for areas outside the editor, e.g. the business area under `#/b/...`.
 * Each entry owns a hash prefix and renders everything under it.
 */
import { type ComponentType, lazy } from "react";
import { hasWorkspace, reachesOthers } from "../api/server.ts";
import { entriesOf } from "../entries/index.ts";

export interface ExtraRoute {
  /** Hash prefix, for example `#/b/`. */
  prefix: string;
  Component: ComponentType<{ path: string }>;
  /** While this is false the address leads to the start page. */
  offered?: () => boolean;
}

/** The screens behind emailed links share one small chunk. */
const tokenScreen = (name: "InviteScreen" | "ResetScreen" | "VerifyScreen" | "ForgotScreen") =>
  lazy(() => import("../features/auth/TokenScreens.tsx").then((m) => ({ default: m[name] })));

const OWN: ExtraRoute[] = [
  {
    prefix: "#/b/",
    Component: lazy(() => import("../business/index.tsx")),
    offered: hasWorkspace,
  },
  { prefix: "#/invite", Component: tokenScreen("InviteScreen"), offered: reachesOthers },
  { prefix: "#/reset-password", Component: tokenScreen("ResetScreen"), offered: reachesOthers },
  { prefix: "#/verify-email", Component: tokenScreen("VerifyScreen"), offered: reachesOthers },
  { prefix: "#/forgot-password", Component: tokenScreen("ForgotScreen"), offered: reachesOthers },
];

/** Asked for anew each time: an entry file may itself lead here while it is being read. */
export const extraRoutes = (): ExtraRoute[] => [...OWN, ...entriesOf("screens")];
