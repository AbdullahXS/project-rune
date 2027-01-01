/**
 * What the interface offers. The server decides every request (services/access.py); this only
 * keeps controls a role cannot use off the screen.
 */
import type { Level, Role, Workspace } from "../api/endpoints.ts";
import { localChosen } from "../api/local.ts";

export const ROLE_RANK: Record<Role, number> = {
  guest: 0,
  viewer: 1,
  creator: 2,
  manager: 3,
  admin: 4,
  owner: 5,
};

export const ROLES: Role[] = ["owner", "admin", "manager", "creator", "viewer", "guest"];

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  creator: "Creator",
  viewer: "Viewer",
  guest: "Guest",
};

export const ROLE_HELP: Record<Role, string> = {
  owner: "Everything, including deleting the organisation.",
  admin: "Members and settings, and everything a manager can do.",
  manager: "Invitations, teams, clients, workspaces and access.",
  creator: "Creates and edits in open workspaces and the library.",
  viewer: "Reads open workspaces.",
  guest: "Only the workspaces you share with them.",
};

export const LEVEL_LABEL: Record<Level, string> = {
  view: "Can view",
  comment: "Can comment",
  edit: "Can edit",
};

export const atLeast = (role: Role, min: Role) => ROLE_RANK[role] >= ROLE_RANK[min];

/** Roles `mine` may hand out: never above its own. */
export const assignableRoles = (mine: Role) => ROLES.filter((r) => ROLE_RANK[r] <= ROLE_RANK[mine]);

/** Changing or removing a member takes admin, and never someone above you. */
export const canManageMember = (mine: Role, theirs: Role) =>
  atLeast(mine, "admin") && ROLE_RANK[theirs] <= ROLE_RANK[mine];

/** Workspaces where this person can create and change things. Archived ones are read-only. */
export const editableWorkspaces = (workspaces: Workspace[]) =>
  workspaces.filter((w) => w.level === "edit" && !w.archived_at);

/** The library without a client. On this computer nobody speaks of an organisation. */
export const everywhere = () => (localChosen() ? "For all clients" : "Organisation-wide");

/** Organisation-wide library items are editable from creator up, and hidden from guests. */
export const canEditLibrary = (
  role: Role,
  workspaceId: string | null,
  workspaces: Workspace[],
): boolean =>
  workspaceId === null
    ? atLeast(role, "creator")
    : editableWorkspaces(workspaces).some((w) => w.id === workspaceId);
