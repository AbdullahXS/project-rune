/**
 * Mount point for areas outside the editor, e.g. the business area under `#/b/...`.
 * Each entry owns a hash prefix and renders everything under it.
 */
import { type ComponentType, lazy } from "react";
import { entriesOf } from "../entries/index.ts";

export interface ExtraRoute {
  /** Hash prefix, for example `#/b/`. */
  prefix: string;
  Component: ComponentType<{ path: string }>;
}

/** The screens behind emailed links share one small chunk. */
const tokenScreen = (name: "InviteScreen" | "ResetScreen" | "VerifyScreen" | "ForgotScreen") =>
  lazy(() => import("../features/auth/TokenScreens.tsx").then((m) => ({ default: m[name] })));

const OWN: ExtraRoute[] = [
  { prefix: "#/b/", Component: lazy(() => import("../business/index.tsx")) },
  { prefix: "#/invite", Component: tokenScreen("InviteScreen") },
  { prefix: "#/reset-password", Component: tokenScreen("ResetScreen") },
  { prefix: "#/verify-email", Component: tokenScreen("VerifyScreen") },
  { prefix: "#/forgot-password", Component: tokenScreen("ForgotScreen") },
];

/** Asked for anew each time: an entry file may itself lead here while it is being read. */
export const extraRoutes = (): ExtraRoute[] => [...OWN, ...entriesOf("screens")];
