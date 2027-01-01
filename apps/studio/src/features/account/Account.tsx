import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Form } from "react-aria-components";
import { api } from "../../api/client.ts";
import type { Session } from "../../api/endpoints.ts";
import { localChosen } from "../../api/local.ts";
import { errorMessage } from "../../api/messages.ts";
import { MyDeleted } from "../../business/deleted/Deleted.tsx";
import { endpoints, keys, unwrap, useAction, useCapabilities } from "../../business/query.ts";
import { go, href } from "../../business/route.ts";
import {
  ConfirmDialog,
  formatBytes,
  formatDate,
  Load,
  Notice,
  Page,
  Section,
} from "../../business/ui.tsx";
import { getPlatform } from "../../platform/index.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { timeAgo } from "../projects/format.ts";
import { deviceName } from "./device.ts";
import { LegalLinks } from "./LegalLinks.tsx";
import { NotificationSettings } from "./NotificationSettings.tsx";
import { SignIns } from "./SignIns.tsx";
import { TwoFactor } from "./TwoFactor.tsx";

const TABS = [
  { id: "profile", label: "Profile" },
  { id: "security", label: "Security" },
  { id: "notifications", label: "Notifications" },
  { id: "data", label: "Your data" },
  { id: "deleted", label: "Recently deleted" },
];
/** On this computer the app signs its owner in by itself: there is no password to change or protect. */
const shownTabs = () => TABS.filter((t) => !(t.id === "security" && localChosen()));

function DisplayName({ current }: { current: string }) {
  const [name, setName] = useState(current);
  const save = useAction(keys.orgs);
  return (
    <form
      className="bz-inline"
      onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          const r = await endpoints.account.updateProfile(name.trim());
          // Names show everywhere from the session, so publish the new one.
          if (r.ok) api.session.setState({ status: "signedIn", user: r.data }, true);
          return r;
        });
      }}
    >
      <TextField label="Name" value={name} onChange={setName} maxLength={120} />
      <Button type="submit" isDisabled={save.busy || !name.trim() || name.trim() === current}>
        Save name
      </Button>
      {save.error ? <Notice tone="error">{save.error}</Notice> : null}
    </form>
  );
}

function Profile() {
  const user = useSession().user;
  const capabilities = useCapabilities();
  const send = useAction();
  const [sent, setSent] = useState(false);
  if (!user) return null;
  return (
    <Section title="Profile">
      <DisplayName key={user.display_name} current={user.display_name} />
      <dl className="bz-facts">
        <dt>{localChosen() ? "Workspace" : "Email"}</dt>
        <dd>{localChosen() ? "On this computer" : user.email}</dd>
        {localChosen() ? null : (
          <>
            <dt>Address confirmed</dt>
            <dd>{user.email_verified ? "Yes" : "No"}</dd>
          </>
        )}
      </dl>
      {send.error ? <Notice tone="error">{send.error}</Notice> : null}
      {user.email_verified || localChosen() ? null : capabilities.data?.email === false ? (
        <p className="hint">This server doesn't send email, so addresses can't be confirmed.</p>
      ) : capabilities.data?.email ? (
        <div className="bz-row">
          <Button
            isDisabled={send.busy || sent}
            onPress={async () => {
              if (await send.run(() => endpoints.account.requestVerification())) setSent(true);
            }}
          >
            Send confirmation email
          </Button>
          {sent ? (
            <span className="hint" role="status">
              Queued. Open the link in the email.
            </span>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

function Password() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [done, setDone] = useState(false);
  const change = useAction(["sessions"]);
  return (
    <Form
      className="bz-form bz-narrow"
      validationBehavior="aria"
      onSubmit={async (e) => {
        e.preventDefault();
        setDone(false);
        if (next.length < 10) return;
        if (await change.run(() => endpoints.account.changePassword(current, next))) {
          setCurrent("");
          setNext("");
          setDone(true);
        }
      }}
    >
      {change.error ? <Notice tone="error">{change.error}</Notice> : null}
      {done ? <Notice>Password changed. Your other sessions were signed out.</Notice> : null}
      <TextField
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={setCurrent}
      />
      <TextField
        label="New password"
        type="password"
        autoComplete="new-password"
        value={next}
        onChange={setNext}
        hint="At least 10 characters."
        error={next && next.length < 10 ? "Use at least 10 characters." : null}
      />
      <div>
        <Button type="submit" isDisabled={change.busy || !current || next.length < 10}>
          Change password
        </Button>
      </div>
    </Form>
  );
}

function Sessions() {
  const query = useQuery({
    queryKey: ["sessions"],
    queryFn: () => unwrap(endpoints.account.sessions()),
  });
  const revoke = useAction(["sessions"]);
  const row = (s: Session) => (
    <tr key={s.id}>
      <td>
        <span className="bz-primary">{deviceName(s.user_agent)}</span>
        <small>
          {s.current ? "This session · " : ""}signed in {formatDate(s.created_at)}
        </small>
      </td>
      <td className="bz-wide">Active {timeAgo(s.last_used_at)}</td>
      <td className="bz-cell-actions">
        {s.current ? null : (
          <Button
            variant="ghost"
            aria-label={`Sign out ${deviceName(s.user_agent)}`}
            isDisabled={revoke.busy}
            onPress={() => void revoke.run(() => endpoints.account.revokeSession(s.id))}
          >
            Sign out
          </Button>
        )}
      </td>
    </tr>
  );
  return (
    <>
      {revoke.error ? <Notice tone="error">{revoke.error}</Notice> : null}
      <Load query={query}>
        {(list) => (
          <>
            <table className="bz-table">
              <thead>
                <tr>
                  <th scope="col">Device</th>
                  <th scope="col" className="bz-wide">
                    Last used
                  </th>
                  <th scope="col">
                    <span className="bz-sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>{list.map(row)}</tbody>
            </table>
            {list.length > 1 ? (
              <div className="bz-row">
                <Button
                  isDisabled={revoke.busy}
                  onPress={() => void revoke.run(() => endpoints.account.revokeOtherSessions())}
                >
                  Sign out everywhere else
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Load>
    </>
  );
}

function Storage() {
  const query = useQuery({
    queryKey: ["personal-storage"],
    queryFn: () => unwrap(endpoints.account.storage()),
  });
  return (
    <Load query={query}>
      {({ used, max }) => (
        <p>
          {max === null
            ? `${formatBytes(used)} used by your personal cloud projects and files.`
            : `${formatBytes(used)} of ${formatBytes(max)} used by your personal cloud projects and files. Recently deleted ones count until they are erased.`}
        </p>
      )}
    </Load>
  );
}

function Data() {
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const exporting = useAction();
  return (
    <>
      {localChosen() ? null : (
        <Section title="Storage">
          <Storage />
        </Section>
      )}
      <Section title="Export">
        <p>
          Your profile, organisation memberships, personal projects, sessions and notifications, as
          a JSON file. Organisation content belongs to the organisation and isn't included.
        </p>
        {exporting.error ? <Notice tone="error">{exporting.error}</Notice> : null}
        <div>
          <Button
            isDisabled={exporting.busy}
            onPress={async () => {
              const r = await exporting.run(() => endpoints.account.exportData());
              if (!r) return;
              await getPlatform().files.save(
                new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" }),
                "rune-account.json",
              );
            }}
          >
            {exporting.busy ? "Preparing…" : "Download my data"}
          </Button>
        </div>
      </Section>
      {localChosen() ? null : (
        <Section title="Delete account">
          <div className="bz-danger">
            <p>
              Your personal cloud projects and sign-in are erased. Projects in this browser stay. If
              you are the only owner of an organisation, hand it over or delete it first.
            </p>
            <Button variant="danger" onPress={() => setDeleting(true)}>
              Delete account
            </Button>
          </div>
        </Section>
      )}
      {deleting ? (
        <ConfirmDialog
          title="Delete your account?"
          body={
            <TextField
              label="Your password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={setPassword}
            />
          }
          confirmLabel="Delete my account"
          typeToConfirm="delete"
          onConfirm={async () => {
            const r = await endpoints.account.remove(password);
            if (!r.ok) {
              const organisations = (
                r.error.details as { organisations?: { name: string }[] } | undefined
              )?.organisations;
              return organisations?.length
                ? `${errorMessage(r.error)} (${organisations.map((o) => o.name).join(", ")})`
                : errorMessage(r.error);
            }
            api.endSession();
            window.location.hash = "#/";
            return null;
          }}
          onClose={() => {
            setDeleting(false);
            setPassword("");
          }}
        />
      ) : null}
    </>
  );
}

export default function Account({ tab }: { tab: string }) {
  const current = shownTabs().find((t) => t.id === tab)?.id ?? "profile";
  return (
    <Page
      title={localChosen() ? "Your details" : "Account"}
      views={
        <nav className="bz-tabs" aria-label="Account">
          {shownTabs().map((t) => (
            <a
              key={t.id}
              href={href("account", t.id)}
              aria-current={t.id === current ? "page" : undefined}
            >
              {t.label}
            </a>
          ))}
        </nav>
      }
      actions={
        <Button variant="ghost" onPress={() => go()}>
          {localChosen() ? "Back to workspace" : "Back to organisation"}
        </Button>
      }
    >
      {current === "profile" ? <Profile /> : null}
      {current === "notifications" ? <NotificationSettings /> : null}
      {current === "security" ? (
        <>
          <Section title="Password">
            <Password />
          </Section>
          <Section title="Two-factor sign-in">
            <TwoFactor />
          </Section>
          <Section title="Sessions">
            <Sessions />
          </Section>
          <Section title="Recent sign-ins">
            <SignIns />
          </Section>
        </>
      ) : null}
      {current === "data" ? <Data /> : null}
      {current === "deleted" ? <MyDeleted /> : null}
      <LegalLinks />
    </Page>
  );
}
