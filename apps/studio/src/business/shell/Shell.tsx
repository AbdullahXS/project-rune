import { ArrowLeft, Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { AccountMenu } from "../../features/auth/AccountMenu.tsx";
import { Wordmark } from "../../ui/Brand.tsx";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { ThemeToggle } from "../../ui/ThemeToggle.tsx";
import { sectionsFor } from "../nav.ts";
import { ROLE_LABEL } from "../permissions.ts";
import { go, href } from "../route.ts";
import { Loading } from "../ui.tsx";
import { Notifications } from "./Notifications.tsx";

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export function Shell({
  orgs,
  org,
  section,
  children,
}: {
  orgs: Org[];
  org: Org | undefined;
  section: string;
  children: ReactNode;
}) {
  const online = useOnline();
  return (
    <div className="bz">
      <button
        type="button"
        className="bz-skip"
        onClick={() => document.getElementById("bz-main")?.focus()}
      >
        Skip to content
      </button>
      <header className="bz-rail">
        <div className="bz-rail-top">
          <Menu
            trigger={
              <Button
                variant="ghost"
                className="bz-switch"
                aria-label={`${org?.name ?? "Organisations"}: switch organisation`}
              >
                <Building2 size={15} aria-hidden />
                <span className="bz-switch-name">{org?.name ?? "Organisations"}</span>
                <ChevronsUpDown size={13} aria-hidden />
              </Button>
            }
          >
            {orgs.map((o) => (
              <MenuItem
                key={o.id}
                id={o.id}
                {...(o.id === org?.id && { icon: Check })}
                hint={ROLE_LABEL[o.role]}
                onAction={() => go(o.id, "home")}
              >
                {o.name}
              </MenuItem>
            ))}
            <MenuItem id="new" icon={Plus} onAction={() => go("new")}>
              New organisation
            </MenuItem>
          </Menu>
          <div className="bz-rail-tools">
            <Notifications />
            <ThemeToggle />
            <AccountMenu />
          </div>
        </div>
        {org ? (
          <nav className="bz-nav" aria-label="Organisation">
            {sectionsFor(org.role).map(({ id, label, icon: Icon }) => (
              <a
                key={id}
                href={href(org.id, id)}
                aria-current={section === id ? "page" : undefined}
              >
                <Icon size={15} strokeWidth={1.75} aria-hidden />
                {label}
              </a>
            ))}
          </nav>
        ) : null}
        <a className="bz-back" href="#/">
          <ArrowLeft size={14} aria-hidden />
          <Wordmark height={13} /> Studio
        </a>
      </header>
      <main className="bz-main" id="bz-main" tabIndex={-1}>
        {online ? null : (
          <div className="bz-offline" role="status">
            You're offline. What you see may be out of date, and changes here can't be saved.
          </div>
        )}
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </main>
    </div>
  );
}
