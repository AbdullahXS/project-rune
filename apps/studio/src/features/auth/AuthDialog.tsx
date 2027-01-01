import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { Form } from "react-aria-components";
import { api } from "../../api/client.ts";
import { enterLocal, localChosen, takeEnter } from "../../api/local.ts";
import { errorMessage } from "../../api/messages.ts";
import { apiBase, offersServer } from "../../api/server.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { useAuthDialog } from "./auth-dialog-store.ts";
import { type AuthFeedback, authFeedback } from "./messages.ts";
import { LocalWorkspace, ServerSetting } from "./ServerSetting.tsx";
import { SsoDialog } from "./SsoDialog.tsx";

const EMPTY: AuthFeedback = { fields: {} };

/** Mounted once at the app root; opened from anywhere through `useAuthDialog().show()`. */
export function AuthDialog() {
  const { open, mode, invited, show, close, setMode } = useAuthDialog();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [feedback, setFeedback] = useState<AuthFeedback>(EMPTY);
  const [busy, setBusy] = useState(false);
  /** Set when the password was right and the account also needs a code. */
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const register = mode === "register";

  // Fresh state each time the dialog opens or the mode flips; never keep a password around.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on open/mode change only
  useEffect(() => {
    setPassword("");
    setFeedback(EMPTY);
    setMfaToken(null);
    setCode("");
  }, [open, mode]);

  useEffect(() => {
    if (invited) setEmail(invited.email);
  }, [invited]);

  const openLocal = async () => {
    setBusy(true);
    setFeedback(EMPTY);
    const problem = await enterLocal(api);
    setBusy(false);
    if (problem) setFeedback({ fields: {}, form: problem });
    else close();
  };
  // Chosen on the page before this one.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the app starts
  useEffect(() => {
    if (!isTauri() || !takeEnter()) return;
    show("signIn");
    void openLocal();
  }, []);

  const submitCode = async () => {
    if (busy || !mfaToken || code.trim().length < 6) return;
    setBusy(true);
    setFeedback(EMPTY);
    const result = await api.verifyMfa(mfaToken, code.trim());
    setBusy(false);
    if (result.ok) return close();
    // The half-finished sign-in expired: start again from the password.
    if (result.error.code === "invalid_token") setMfaToken(null);
    setCode("");
    setFeedback({ fields: {}, form: errorMessage(result.error) });
  };

  const submit = async () => {
    if (busy) return;
    const local: AuthFeedback = { fields: {} };
    if (!email.trim()) local.fields.email = "Enter your email address.";
    if (!password) local.fields.password = "Enter your password.";
    else if (register && password.length < 10)
      local.fields.password = "Use at least 10 characters.";
    if (Object.keys(local.fields).length > 0) return setFeedback(local);

    setBusy(true);
    setFeedback(EMPTY);
    const result = register
      ? await api.register(email.trim(), password, displayName.trim(), invited?.token)
      : await api.login(email.trim(), password);
    setBusy(false);
    if (result.ok) {
      setPassword("");
      close();
    } else if (result.error.code === "mfa_required") {
      const details = result.error.details as { mfa_token?: string } | undefined;
      setPassword("");
      setMfaToken(details?.mfa_token ?? null);
    } else setFeedback(authFeedback(result.error, mode));
  };

  if (!open) return offersServer() ? <SsoDialog /> : null;

  if (mfaToken)
    return (
      <Dialog title="Two-factor sign-in" isOpen onOpenChange={(o) => !o && close()}>
        <Form
          onSubmit={(e) => {
            e.preventDefault();
            void submitCode();
          }}
          validationBehavior="aria"
          style={{ display: "flex", flexDirection: "column", gap: 16 }}
        >
          {feedback.form ? (
            <div className="notice" role="alert" style={{ marginBottom: 0 }}>
              {feedback.form}
            </div>
          ) : null}
          <TextField
            label="Code from your authenticator, or a recovery code"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
            autoFocus
          />
          <div className="dialog-actions">
            <Button onPress={close}>Cancel</Button>
            <Button variant="primary" type="submit" isDisabled={busy || code.trim().length < 6}>
              {busy ? "Please wait…" : "Verify"}
            </Button>
          </div>
        </Form>
      </Dialog>
    );

  // In the Windows app: this computer, or where there is one a server whose address comes first.
  if (isTauri() && (apiBase() === null || localChosen()))
    return (
      <Dialog
        title={offersServer() ? "Workspace" : "Workspace on this computer"}
        isOpen
        onOpenChange={(o) => !o && !busy && close()}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {feedback.form ? (
            <div className="notice" role="alert" style={{ marginBottom: 0 }}>
              {feedback.form}
            </div>
          ) : null}
          {offersServer() ? null : <p>Clients, jobs and deliveries, kept on this computer.</p>}
          <LocalWorkspace onEnter={() => void openLocal()} busy={busy} />
          {offersServer() ? <ServerSetting /> : null}
        </div>
      </Dialog>
    );

  return (
    <Dialog
      title={register ? "Create your account" : "Sign in"}
      isOpen
      onOpenChange={(o) => !o && close()}
    >
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        validationBehavior="aria"
        style={{ display: "flex", flexDirection: "column", gap: 16 }}
      >
        {isTauri() ? <ServerSetting /> : null}
        {feedback.form ? (
          <div className="notice" role="alert" style={{ marginBottom: 0 }}>
            {feedback.form}
          </div>
        ) : null}
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          autoFocus
          error={feedback.fields.email}
        />
        {register ? (
          <TextField
            label="Display name (optional)"
            autoComplete="name"
            value={displayName}
            onChange={setDisplayName}
            maxLength={120}
            error={feedback.fields.displayName}
          />
        ) : null}
        <TextField
          label="Password"
          type="password"
          autoComplete={register ? "new-password" : "current-password"}
          value={password}
          onChange={setPassword}
          hint={register ? "At least 10 characters." : undefined}
          error={feedback.fields.password}
        />
        {register ? null : (
          <div>
            <Button
              variant="ghost"
              onPress={() => {
                close();
                window.location.hash = "#/forgot-password";
              }}
            >
              Forgot your password?
            </Button>
            {isTauri() ? (
              <p className="hint">
                Does your organisation sign in through its own provider? The app cannot do that yet.
                Use Rune in the browser.
              </p>
            ) : null}
          </div>
        )}
        <div className="dialog-actions">
          <Button variant="ghost" onPress={() => setMode(register ? "signIn" : "register")}>
            {register ? "I have an account" : "Create an account"}
          </Button>
          <Button onPress={close}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={busy}>
            {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
