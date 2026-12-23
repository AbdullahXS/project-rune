import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import { type ReactNode, Suspense, useEffect, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { AccountMenu } from "../../features/auth/AccountMenu.tsx";
import { Wordmark } from "../../ui/Brand.tsx";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { ThemeToggle } from "../../ui/ThemeToggle.tsx";
import { sectionsFor } from "../nav.ts";
import { ROLE_LABEL } from "../permissions.ts";
import { go, href } from "../route.ts";
import { DrawerContext, Loading } from "../ui.tsx";
import { Notifications } from "./Notifications.tsx";
import { Search } from "./Search.tsx";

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
  const [drawer, setDrawer] = useState(false);
  // Choosing a place puts the drawer away, and so does Escape.
  useEffect(() => {
    const close = () => setDrawer(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("hashchange", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("hashchange", close);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <div className="bz" data-drawer={drawer || undefined}>
      <button
        type="button"
        className="bz-skip"
        onClick={() => document.getElementById("bz-main")?.focus()}
      >
        Skip to content
      </button>
      <header className="bz-rail">
        <a className="bz-brand" href="#/" aria-label="Studio">
          <Wordmark height={13} />
        </a>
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
        {org ? <Search key={org.id} org={org} /> : null}
        {org ? (
          <nav className="bz-nav" aria-label="Organisation">
            {sectionsFor(org.role).map(({ id, label, icon: Icon }) => (
              <a
                key={id}
                href={href(org.id, id)}
                aria-current={section === id ? "page" : undefined}
              >
                <Icon size={16} strokeWidth={1.5} aria-hidden />
                {label}
              </a>
            ))}
          </nav>
        ) : null}
        <div className="bz-rail-tools">
          <AccountMenu />
          <Notifications />
          <ThemeToggle />
        </div>
      </header>
      {drawer ? (
        <button
          type="button"
          className="bz-scrim"
          aria-label="Close sidebar"
          onClick={() => setDrawer(false)}
        />
      ) : null}
      <main className="bz-main" id="bz-main" tabIndex={-1}>
        {online ? null : (
          <div className="bz-offline" role="status">
            Offline. Changes can't be saved.
          </div>
        )}
        <DrawerContext.Provider value={() => setDrawer(true)}>
          <Suspense fallback={<Loading />}>{children}</Suspense>
        </DrawerContext.Provider>
      </main>
    </div>
  );
}
