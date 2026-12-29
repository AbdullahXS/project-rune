/**
 * The screens behind emailed links: invitation, password reset and address confirmation, plus
 * asking for a reset link. The token lives in the URL fragment, so signing in or registering on
 * the invitation screen keeps it.
 */
import { useCallback, useEffect, useState } from "react";
import { Form } from "react-aria-components";
import { api } from "../../api/client.ts";
import { createEndpoints, type InvitationPreview } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { useAuthDialog } from "./auth-dialog-store.ts";
import "./token-screens.css";

const endpoints = createEndpoints(api);

/** `#/invite?token=abc` -> "abc". */
export const tokenFrom = (path: string) =>
  new URLSearchParams(path.slice(path.indexOf("?") + 1)).get("token") ?? "";

function Card({ title, children }: { title: string; children?: React.ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Rune`;
    return () => {
      document.title = "Rune";
    };
  }, [title]);
  return (
    <main className="token-screen">
      <div>
        <h1>{title}</h1>
        {children}
        <p>
          <a href="#/">Go to Studio</a>
        </p>
      </div>
    </main>
  );
}

function Invite({ token }: { token: string }) {
  const session = useSession();
  const show = useAuthDialog((s) => s.show);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setProblem(null);
    const r = await endpoints.invitations.preview(token);
    if (r.ok) setPreview(r.data);
    else setProblem(errorMessage(r.error));
  }, [token]);
  useEffect(() => void load(), [load]);

  if (problem)
    return (
      <Card title="Invitation">
        <p role="alert">{problem}</p>
        <Button onPress={() => void load()}>Try again</Button>
      </Card>
    );
  if (!preview)
    return (
      <Card title="Invitation">
        <p role="status">Checking the invitation…</p>
      </Card>
    );

  const invited = { token, email: preview.email };
  const email = session.user?.email.toLowerCase();
  const wrongAccount = email !== undefined && email !== preview.email.toLowerCase();

  return (
    <Card title={`Join ${preview.organisation_name}`}>
      <p>
        You're invited as <strong>{preview.role}</strong>, using <strong>{preview.email}</strong>.
      </p>
      {refusal ? <p role="alert">{refusal}</p> : null}
      {session.status !== "signedIn" ? (
        <>
          <div className="token-row">
            <Button variant="primary" onPress={() => show("register", invited)}>
              Create an account
            </Button>
            <Button onPress={() => show("signIn", invited)}>Sign in</Button>
          </div>
        </>
      ) : wrongAccount ? (
        <>
          <p role="alert">
            You're signed in as {session.user.email}. Sign out, then sign in with {preview.email}.
          </p>
          <Button onPress={() => void api.logout()}>Sign out</Button>
        </>
      ) : (
        <Button
          variant="primary"
          isDisabled={busy}
          onPress={async () => {
            setBusy(true);
            setRefusal(null);
            const r = await endpoints.invitations.accept(token);
            setBusy(false);
            if (r.ok) window.location.hash = `#/b/${r.data.org_id}/home`;
            else if (r.error.code === "already_member") window.location.hash = "#/b/";
            else setRefusal(errorMessage(r.error));
          }}
        >
          Accept invitation
        </Button>
      )}
    </Card>
  );
}

function Reset({ token }: { token: string }) {
  const show = useAuthDialog((s) => s.show);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (done)
    return (
      <Card title="Password changed">
        <p>All sessions were signed out.</p>
        <Button variant="primary" onPress={() => show("signIn")}>
          Sign in
        </Button>
      </Card>
    );
  return (
    <Card title="Choose a new password">
      <Form
        validationBehavior="aria"
        className="token-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (password.length < 10) return;
          const r = await endpoints.account.resetPassword(token, password);
          if (!r.ok) return setProblem(errorMessage(r.error));
          api.endSession();
          setDone(true);
        }}
      >
        {problem ? <p role="alert">{problem}</p> : null}
        <TextField
          label="New password (10 or more)"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          autoFocus
        />
        <Button variant="primary" type="submit" isDisabled={password.length < 10}>
          Set password
        </Button>
      </Form>
    </Card>
  );
}

function Verify({ token }: { token: string }) {
  const [state, setState] = useState<"ready" | "busy" | "done">("ready");
  const [problem, setProblem] = useState<string | null>(null);
  if (state === "done") return <Card title="Address confirmed" />;
  return (
    <Card title="Confirm your email address">
      {problem ? <p role="alert">{problem}</p> : null}
      {/* A click, not on load: mail scanners that open links must not spend the token. */}
      <Button
        variant="primary"
        isDisabled={state === "busy"}
        onPress={async () => {
          setState("busy");
          const r = await endpoints.account.verifyEmail(token);
          if (r.ok) {
            await api.restore();
            setState("done");
          } else {
            setProblem(errorMessage(r.error));
            setState("ready");
          }
        }}
      >
        Confirm address
      </Button>
    </Card>
  );
}

function Forgot() {
  const [email, setEmail] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [sendsMail, setSendsMail] = useState<boolean | null>(null);
  useEffect(() => {
    void endpoints.capabilities().then((r) => setSendsMail(r.ok ? r.data.email : null));
  }, []);
  if (sendsMail === false)
    return (
      <Card title="Reset your password">
        <p>This server doesn't send email. Ask whoever runs it.</p>
      </Card>
    );
  return (
    <Card title="Reset your password">
      {asked ? (
        <p role="status">
          If an account exists for {email}, a reset link is on its way. It works for one hour.
        </p>
      ) : (
        <Form
          validationBehavior="aria"
          className="token-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setProblem(null);
            const r = await endpoints.account.forgotPassword(email.trim());
            if (r.ok) setAsked(true);
            else setProblem(errorMessage(r.error));
          }}
        >
          {problem ? <p role="alert">{problem}</p> : null}
          <TextField label="Email" type="email" value={email} onChange={setEmail} autoFocus />
          <Button variant="primary" type="submit" isDisabled={!email.includes("@")}>
            Send reset link
          </Button>
        </Form>
      )}
    </Card>
  );
}

/** A link opened in a tab where somebody was signing in: its page is what they are to see. */
const useOnTop = (path: string) =>
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for every link
  useEffect(() => useAuthDialog.getState().close(), [path]);

export function InviteScreen({ path }: { path: string }) {
  useOnTop(path);
  return <Invite key={tokenFrom(path)} token={tokenFrom(path)} />;
}
export function ResetScreen({ path }: { path: string }) {
  useOnTop(path);
  return <Reset token={tokenFrom(path)} />;
}
export function VerifyScreen({ path }: { path: string }) {
  useOnTop(path);
  return <Verify token={tokenFrom(path)} />;
}
export function ForgotScreen() {
  return <Forgot />;
}
