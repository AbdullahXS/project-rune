import { useEffect, useState } from "react";
import { Form } from "react-aria-components";
import { api } from "../../api/client.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { useAuthDialog } from "./auth-dialog-store.ts";
import { type AuthFeedback, authFeedback } from "./messages.ts";

const EMPTY: AuthFeedback = { fields: {} };

/** Mounted once at the app root; opened from anywhere through `useAuthDialog().show()`. */
export function AuthDialog() {
  const { open, mode, close, setMode } = useAuthDialog();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [feedback, setFeedback] = useState<AuthFeedback>(EMPTY);
  const [busy, setBusy] = useState(false);
  const register = mode === "register";

  // Fresh state each time the dialog opens or the mode flips; never keep a password around.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on open/mode change only
  useEffect(() => {
    setPassword("");
    setFeedback(EMPTY);
  }, [open, mode]);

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
      ? await api.register(email.trim(), password, displayName.trim())
      : await api.login(email.trim(), password);
    setBusy(false);
    if (result.ok) {
      setPassword("");
      close();
    } else setFeedback(authFeedback(result.error, mode));
  };

  return (
    <Dialog
      title={register ? "Create your account" : "Sign in"}
      isOpen={open}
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
        <p className="hint" style={{ margin: 0 }}>
          {register
            ? "An account lets you back up projects to the cloud and open them on other devices."
            : "Sign in to sync your projects. Everything still works without an account."}
        </p>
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
