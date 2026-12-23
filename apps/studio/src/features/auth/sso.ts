/**
 * Single sign-on leaves and re-enters the app by full page loads: `/login?org=<id>` starts it,
 * and the server comes back to `/login?sso_error=<code>` or `/?sso=ok`.
 */
const MESSAGES: Record<string, string> = {
  sso_cancelled: "Sign-in was cancelled.",
  sso_domain: "That email address isn't allowed for this organisation.",
  sso_email_unverified: "Your identity provider hasn't verified that email address.",
  sso_invitation_required: "You need an invitation to this organisation first.",
  sso_link_required:
    "An account already uses that email address. Sign in with your password, then link it under Integrations.",
  sso_already_linked: "That identity is already linked to another account.",
  sso_no_access: "You don't have access to that organisation.",
  sso_other_organisations:
    "This account belongs to other organisations too, so sign in with your password.",
  sso_mfa: "This account uses two-step sign-in, so sign in with your password.",
  sso_sign_in: "Sign in first, then link your account.",
  sso_signed_in: "You're already signed in. Sign out first.",
  sso_state: "That sign-in took too long or was already used. Start again.",
  sso_provider_error: "The identity provider couldn't complete the sign-in.",
  sso_invalid_token: "The identity provider's answer couldn't be verified.",
  not_configured: "Single sign-on isn't set up here.",
};

export const ssoMessage = (code: string) => MESSAGES[code] ?? "Single sign-on didn't work.";

export type SsoEntry = { org: string } | { error: string } | { done: true } | null;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function readSso(location: { pathname: string; search: string }): SsoEntry {
  const query = new URLSearchParams(location.search);
  if (query.get("sso") === "ok") return { done: true };
  if (!/\/login\/?$/.test(location.pathname)) return null;
  const error = query.get("sso_error");
  if (error !== null) return { error: ssoMessage(error) };
  const org = query.get("org") ?? "";
  return UUID.test(org) ? { org } : null;
}
