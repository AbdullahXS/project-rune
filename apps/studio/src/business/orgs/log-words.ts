/** The security log in words. Every kind the server writes has a sentence. */
import type { SecurityEntry } from "../../api/production.ts";
import { ROLE_LABEL } from "../permissions.ts";

/** What each group in the filter covers. */
export const GROUPS: { id: string; label: string; kinds: Record<string, string> }[] = [
  {
    id: "people",
    label: "People and access",
    kinds: {
      "invitation.created": "invited somebody",
      "invitation.revoked": "took back an invitation",
      "member.joined": "joined",
      "member.updated": "changed the role of",
      "member.removed": "removed",
      "member.left": "left",
      "access.granted": "gave workspace access to",
      "access.removed": "took workspace access from",
    },
  },
  { id: "sign-ins", label: "Sign-ins", kinds: { "member.signed_in": "signed in" } },
  {
    id: "links",
    label: "Share links",
    kinds: {
      "share_link.created": "created a share link",
      "share_link.revoked": "ended a share link",
    },
  },
  {
    id: "connections",
    label: "Keys and connections",
    kinds: {
      "api_key.created": "created an API key",
      "api_key.revoked": "ended an API key",
      "integration.configured": "set up a connection",
      "integration.removed": "removed a connection",
      "webhook.created": "added a webhook",
      "webhook.updated": "changed a webhook",
      "webhook.deleted": "removed a webhook",
      "webhook.secret_rotated": "renewed the secret of a webhook",
      "extension.installed": "installed an extension",
      "extension.updated": "updated an extension",
      "extension.enabled": "turned on an extension",
      "extension.disabled": "turned off an extension",
      "extension.uninstalled": "removed an extension",
      "extension.configured": "set up an extension",
    },
  },
  {
    id: "data",
    label: "Data",
    kinds: {
      "organisation.created": "created the organisation",
      "organisation.deleted": "deleted the organisation",
      "organisation.restored": "brought back the organisation",
      "project.erased": "erased a project for good",
      "project.version_deleted": "deleted a published version",
      "resource.erased": "erased a library file for good",
      "takeout.asked": "asked for an archive",
      "takeout.downloaded": "downloaded an archive",
    },
  },
];

export const WORDS: Record<string, string> = Object.assign({}, ...GROUPS.map((g) => g.kinds));

const METHOD: Record<string, string> = {
  password: "with a password",
  code: "with a password and a code",
  sso: "through your sign-in service",
  register: "with a new account",
};
/** The links for clients made by somebody who is no longer here. */
const LEFT_LINKS: Record<string, (n: number) => string> = {
  kept: (n) => (n === 1 ? "1 link of theirs stays open" : `${n} links of theirs stay open`),
  ended: (n) => (n === 1 ? "1 link of theirs ended" : `${n} links of theirs ended`),
};
const LEVEL: Record<string, string> = { view: "to view", comment: "to comment", edit: "to edit" };

/** Who, what they did, to whom. Erasing by the day has no person behind it. */
export function sentence(e: SecurityEntry, me?: string): string {
  const own = e.actor_id !== null && e.actor_id === me;
  const who = own ? "You" : e.actor_id ? (e.actor_name ?? "Somebody no longer here") : "Rune";
  const words = WORDS[e.kind] ?? e.kind.replace(/[._]/g, " ");
  const whom =
    e.object_type === "user" && e.object_id !== e.actor_id
      ? (e.object_name ?? "somebody no longer here")
      : "";
  return [who, words, whom].filter(Boolean).join(" ");
}

/** The detail beneath: only what the entry holds. */
export function detail(e: SecurityEntry): string {
  const text = (key: string) => (typeof e.meta[key] === "string" ? (e.meta[key] as string) : "");
  const role = text("role");
  return [
    text("name") || text("extension"),
    role ? (ROLE_LABEL[role as keyof typeof ROLE_LABEL] ?? role) : "",
    LEVEL[text("level")] ?? text("level"),
    e.kind === "member.signed_in" ? (METHOD[text("method")] ?? text("method")) : "",
    text("links") ? LEFT_LINKS[text("links")]?.(Number(e.meta.count)) : "",
    e.kind.endsWith(".erased") && e.actor_id === null ? "Its days were over" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
