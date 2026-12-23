import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { MfaSetup } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { endpoints, unwrap, useAction } from "../../business/query.ts";
import { Check, FormDialog, Load, Notice } from "../../business/ui.tsx";
import { getPlatform } from "../../platform/index.ts";
import { Button, Dialog, TextField } from "../../ui/primitives.tsx";
import { QrCode } from "./QrCode.tsx";

/** Shown once; the server keeps only hashes. Closing needs a deliberate tick. */
function RecoveryCodes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const [kept, setKept] = useState(false);
  return (
    <Dialog title="Recovery codes" isOpen isDismissable={false} onOpenChange={() => {}}>
      <p>Each code signs you in once if you lose your authenticator. They won't be shown again.</p>
      <ul className="bz-codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="bz-row">
        <Button
          onPress={() =>
            void getPlatform().files.save(
              new Blob([`${codes.join("\n")}\n`], { type: "text/plain" }),
              "rune-recovery-codes.txt",
            )
          }
        >
          Download
        </Button>
      </div>
      <Check label="I have saved these codes" checked={kept} onChange={setKept} />
      <div className="dialog-actions">
        <Button variant="primary" isDisabled={!kept} onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

type Step =
  | { kind: "password" }
  | { kind: "scan"; setup: MfaSetup }
  | { kind: "codes"; codes: string[] }
  | { kind: "disable" }
  | { kind: "renew" };

export function TwoFactor() {
  const status = useQuery({
    queryKey: ["mfa"],
    queryFn: () => unwrap(endpoints.account.mfa()),
  });
  const changed = useAction(["mfa"]);
  const [step, setStep] = useState<Step | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const close = () => {
    setStep(null);
    setPassword("");
    setCode("");
    void changed.run(async () => ({ ok: true, data: null }));
  };
  // A dialog that moved on to the next step must not be closed by the step it replaced.
  const closeIf = (kind: Step["kind"]) => () => {
    setStep((s) => (s?.kind === kind ? null : s));
    setPassword("");
    setCode("");
  };

  return (
    <Load query={status}>
      {(mfa) => (
        <>
          {mfa.enabled ? (
            <>
              <p>
                On. {mfa.recovery_codes_left} recovery{" "}
                {mfa.recovery_codes_left === 1 ? "code" : "codes"} left.
              </p>
              <div className="bz-row">
                <Button onPress={() => setStep({ kind: "renew" })}>New recovery codes</Button>
                <Button variant="danger" onPress={() => setStep({ kind: "disable" })}>
                  Turn off
                </Button>
              </div>
            </>
          ) : (
            <>
              <p>
                Off. With it on, signing in also needs a code from an authenticator app on your
                phone.
              </p>
              <div className="bz-row">
                <Button onPress={() => setStep({ kind: "password" })}>Set up two-factor</Button>
              </div>
            </>
          )}

          {step?.kind === "password" ? (
            <FormDialog
              title="Set up two-factor"
              submitLabel="Continue"
              onClose={closeIf("password")}
              canSubmit={Boolean(password)}
              onSubmit={async () => {
                const r = await endpoints.account.mfaSetup(password);
                if (!r.ok) return errorMessage(r.error);
                setPassword("");
                setStep({ kind: "scan", setup: r.data });
                return "";
              }}
            >
              <TextField
                label="Your password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={setPassword}
                autoFocus
              />
            </FormDialog>
          ) : null}

          {step?.kind === "scan" ? (
            <FormDialog
              title="Scan with your authenticator"
              submitLabel="Turn on"
              onClose={closeIf("scan")}
              canSubmit={code.trim().length >= 6}
              onSubmit={async () => {
                const r = await endpoints.account.mfaEnable(code.trim());
                if (!r.ok) return errorMessage(r.error);
                setCode("");
                setStep({ kind: "codes", codes: r.data.recovery_codes });
                return "";
              }}
            >
              <QrCode text={step.setup.otpauth_uri} label="Two-factor setup code" />
              <p className="hint">
                Can't scan? Enter this key:{" "}
                <code data-testid="mfa-secret">{step.setup.secret}</code>
              </p>
              <TextField
                label="6-digit code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={setCode}
                autoFocus
              />
            </FormDialog>
          ) : null}

          {step?.kind === "codes" ? <RecoveryCodes codes={step.codes} onClose={close} /> : null}

          {step?.kind === "renew" ? (
            <FormDialog
              title="New recovery codes"
              submitLabel="Make new codes"
              onClose={closeIf("renew")}
              canSubmit={code.trim().length >= 6}
              onSubmit={async () => {
                const r = await endpoints.account.recoveryCodes(code.trim());
                if (!r.ok) return errorMessage(r.error);
                setCode("");
                setStep({ kind: "codes", codes: r.data.recovery_codes });
                return "";
              }}
            >
              <Notice>The old codes stop working.</Notice>
              <TextField
                label="Code from your authenticator"
                value={code}
                onChange={setCode}
                autoComplete="one-time-code"
                autoFocus
              />
            </FormDialog>
          ) : null}

          {step?.kind === "disable" ? (
            <FormDialog
              title="Turn off two-factor"
              submitLabel="Turn off"
              danger
              onClose={close}
              canSubmit={Boolean(password) && code.trim().length >= 6}
              onSubmit={async () => {
                const r = await endpoints.account.mfaDisable(password, code.trim());
                return r.ok ? null : errorMessage(r.error);
              }}
            >
              <TextField
                label="Your password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={setPassword}
                autoFocus
              />
              <TextField
                label="Code from your authenticator, or a recovery code"
                value={code}
                onChange={setCode}
                autoComplete="one-time-code"
              />
            </FormDialog>
          ) : null}
        </>
      )}
    </Load>
  );
}
