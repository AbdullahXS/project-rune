/** Entry of the business area (`#/b/...`). Everything under it is loaded on first visit. */
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { lazy, type ReactNode, Suspense, useCallback, useEffect, useState } from "react";
import { api } from "../api/client.ts";
import { localChosen } from "../api/local.ts";
import { Region } from "../engine/Region.tsx";
import { useAuthDialog } from "../features/auth/auth-dialog-store.ts";
import { useSession } from "../sync/hooks.ts";
import { Button } from "../ui/primitives.tsx";
import { sectionsFor } from "./nav.ts";
import { Arrive } from "./projects/Arrive.tsx";
import { endpoints, keys, queryClient, unwrap } from "./query.ts";
import { useWaiting } from "./reviews/view/waiting.ts";
import { go, parsePath } from "./route.ts";
import { NoticeArrive } from "./shell/NoticeArrive.tsx";
import { Shell } from "./shell/Shell.tsx";
import { Empty, Failed, Loading, Page } from "./ui.tsx";
import "./business.css";

const CreateOrg = lazy(() => import("./orgs/CreateOrg.tsx"));
const Account = lazy(() => import("../features/account/Account.tsx"));

const LAST_ORG = "rune.business.org";

function Gate({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="bz-gate">
      <div>
        <h1>{title}</h1>
        {children}
        <p>
          <a href="#/">Back to Studio</a>
        </p>
      </div>
    </main>
  );
}

/** Signed out, offline and "server down" are different things and are said differently. */
function SessionGate({ children }: { children: ReactNode }) {
  const session = useSession();
  const show = useAuthDialog((s) => s.show);
  const [checking, setChecking] = useState(session.status === "unknown");
  const check = useCallback(async () => {
    setChecking(true);
    await api.restore();
    setChecking(false);
  }, []);
  useEffect(() => {
    if (api.session.getState().status === "unknown") void check();
    const onOnline = () => void check();
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [check]);

  if (session.status === "signedIn") return <>{children}</>;
  if (session.status === "signedOut" && localChosen())
    return (
      <Gate title="Workspace on this computer">
        <Button variant="primary" onPress={() => show("signIn")}>
          Open
        </Button>
      </Gate>
    );
  if (session.status === "signedOut")
    return (
      <Gate title="Sign in to work with others">
        <div className="bz-row">
          <Button variant="primary" onPress={() => show("signIn")}>
            Sign in
          </Button>
          <Button onPress={() => show("register")}>Create an account</Button>
        </div>
      </Gate>
    );
  if (checking) return <Loading label="Checking your session…" />;
  const offline = navigator.onLine === false;
  return (
    <Gate title={offline ? "You're offline" : "The server isn't answering"}>
      <p>Projects on this device still work in Studio.</p>
      <Button onPress={() => void check()}>Try again</Button>
    </Gate>
  );
}

function Area({ path }: { path: string }) {
  const route = parsePath(path);
  const userId = useSession().user?.id ?? "";
  const orgs = useQuery({
    queryKey: [...keys.orgs, userId],
    queryFn: () => unwrap(endpoints.orgs.list()),
  });

  const list = orgs.data;
  const orgId = route.view === "org" ? route.orgId : undefined;
  const org = list?.find((o) => o.id === orgId);

  useEffect(() => {
    if (org) localStorage.setItem(LAST_ORG, org.id);
  }, [org]);

  // Links from before clients had a view of their own are prepared while somebody is here.
  useWaiting(org, { auto: true });

  // `#/b/` goes to where you were last, or to creating the first organisation.
  useEffect(() => {
    if (route.view !== "root" || !list) return;
    const last = list.find((o) => o.id === localStorage.getItem(LAST_ORG)) ?? list[0];
    window.location.replace(last ? `#/b/${last.id}/home` : "#/b/new");
  }, [route.view, list]);

  if (!list) {
    if (orgs.error) return <Failed error={orgs.error} retry={() => void orgs.refetch()} />;
    return <Loading />;
  }
  if (route.view === "root") return <Loading />;

  if (route.view === "new")
    return (
      <Shell orgs={list} org={undefined} section="new">
        <Region name="New organisation">
          <CreateOrg first={list.length === 0} />
        </Region>
      </Shell>
    );
  if (route.view === "account")
    return (
      <Shell orgs={list} org={undefined} section="account">
        <Region name="Account">
          <Account tab={route.tab} />
        </Region>
      </Shell>
    );

  if (route.view === "notice")
    return (
      <Shell orgs={list} org={undefined} section="notice">
        <Region name="Notice">
          <NoticeArrive key={route.id} id={route.id} />
        </Region>
      </Shell>
    );

  // Links from colleagues and notices: not places to stay, so they have no entry in the sidebar.
  if (org && route.id && (route.section === "open" || route.section === "comment"))
    return (
      <Shell orgs={list} org={org} section="projects">
        <Region name="Project">
          <Arrive
            key={path}
            org={org}
            kind={route.section}
            id={route.id}
            page={new URLSearchParams(path.split("?")[1]).get("page")}
          />
        </Region>
      </Shell>
    );

  const section = org && sectionsFor(org.role).find((s) => s.id === route.section);
  return (
    <Shell orgs={list} org={org} section={route.section}>
      {org && section ? (
        <Region key={`${org.id}/${section.id}`} name={section.label}>
          <section.Component org={org} id={route.id} />
        </Region>
      ) : (
        <Page title="No access">
          <Empty
            title={org ? "This section isn't part of your role" : "You don't have access to this"}
            action={
              <Button onPress={() => (org ? go(org.id, "home") : go())}>
                Go to my organisation
              </Button>
            }
          >
            {org
              ? `You are a ${org.role} of ${org.name}. Ask an admin if you need more.`
              : "It may have been deleted, or your membership was removed or suspended."}
          </Empty>
        </Page>
      )}
    </Shell>
  );
}

export default function BusinessRoute({ path }: { path: string }) {
  const userId = useSession().user?.id;
  // Never show one account's data to the next one signed in on this browser.
  useEffect(() => {
    if (userId === undefined) queryClient.clear();
  }, [userId]);
  return (
    <QueryClientProvider client={queryClient}>
      <SessionGate>
        <Suspense fallback={<Loading />}>
          <Area path={path} />
        </Suspense>
      </SessionGate>
    </QueryClientProvider>
  );
}
