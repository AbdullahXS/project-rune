/**
 * The sections of an organisation. A later area (Production, Deliveries, Integrations) adds one
 * entry with `registerSection`; nothing shows up before its screen exists.
 */
import {
  ClipboardList,
  Contact,
  FolderKanban,
  House,
  Images,
  type LucideIcon,
  MessageSquareText,
  PackageCheck,
  Puzzle,
  Settings,
  Trash2,
  UsersRound,
} from "lucide-react";
import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import type { Org, Role } from "../api/endpoints.ts";
import { localChosen } from "../api/local.ts";
import { atLeast } from "./permissions.ts";

export interface SectionProps {
  org: Org;
  /** Path segment after the section, such as a client id. */
  id: string | undefined;
}

export interface BusinessSection {
  /** URL segment: `#/b/<orgId>/<id>`. */
  id: string;
  label: string;
  icon: LucideIcon;
  visible: (role: Role) => boolean;
  Component: ComponentType<SectionProps> | LazyExoticComponent<ComponentType<SectionProps>>;
}

const everyone = () => true;
const members = (role: Role) => atLeast(role, "viewer");

export const SECTIONS: BusinessSection[] = [
  {
    id: "home",
    label: "Home",
    icon: House,
    visible: everyone,
    Component: lazy(() => import("./home/Home.tsx")),
  },
  {
    id: "production",
    label: "Production",
    icon: ClipboardList,
    visible: everyone,
    Component: lazy(() => import("./production/Production.tsx")),
  },
  {
    id: "reviews",
    label: "Reviews",
    icon: MessageSquareText,
    visible: everyone,
    Component: lazy(() => import("./reviews/Reviews.tsx")),
  },
  {
    id: "deliveries",
    label: "Deliveries",
    icon: PackageCheck,
    visible: members,
    Component: lazy(() => import("./deliveries/Deliveries.tsx")),
  },
  {
    id: "projects",
    label: "Projects",
    icon: FolderKanban,
    visible: everyone,
    Component: lazy(() => import("./projects/Projects.tsx")),
  },
  {
    id: "resources",
    label: "Resources",
    icon: Images,
    visible: everyone,
    Component: lazy(() => import("./library/Library.tsx")),
  },
  {
    id: "clients",
    label: "Clients",
    icon: Contact,
    visible: members,
    Component: lazy(() => import("./clients/Clients.tsx")),
  },
  {
    id: "team",
    label: "Team",
    icon: UsersRound,
    // On one computer there is one person: an invitation could be opened nowhere else.
    visible: (role) => members(role) && !localChosen(),
    Component: lazy(() => import("./team/Team.tsx")),
  },
  {
    id: "integrations",
    label: "Integrations",
    icon: Puzzle,
    visible: members,
    Component: lazy(() => import("./integrations/Integrations.tsx")),
  },
  {
    id: "deleted",
    label: "Recently deleted",
    icon: Trash2,
    // Whoever may change nothing has nothing to bring back; a guest may have a workspace to edit.
    visible: (role) => role !== "viewer",
    Component: lazy(() => import("./deleted/Deleted.tsx")),
  },
  {
    id: "settings",
    label: "Settings",
    icon: Settings,
    visible: everyone,
    Component: lazy(() => import("./orgs/Settings.tsx")),
  },
];

/** Add a section before `before` (by default before Settings). Registering an id twice replaces it. */
export function registerSection(section: BusinessSection, before = "settings"): void {
  const existing = SECTIONS.findIndex((s) => s.id === section.id);
  if (existing >= 0) return void SECTIONS.splice(existing, 1, section);
  const at = SECTIONS.findIndex((s) => s.id === before);
  SECTIONS.splice(at < 0 ? SECTIONS.length : at, 0, section);
}

export const sectionsFor = (role: Role) => SECTIONS.filter((s) => s.visible(role));
