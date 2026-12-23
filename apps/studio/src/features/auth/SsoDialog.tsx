import { useEffect, useState } from "react";
import { api } from "../../api/client.ts";
import { createEndpoints } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { readSso, type SsoEntry } from "./sso.ts";

/** Opens only when the page was reached through a single sign-on address. */
export function SsoDialog() {
  const [entry, setEntry] = useState<SsoEntry>(() => readSso(window.location));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The address has done its job; a reload shouldn't repeat it.
  useEffect(() => {
    if (readSso(window.location)) window.history.replaceState(null, "", `/${window.location.hash}`);
  }, []);

  if (!entry || "done" in entry) return null;
  const close = () => setEntry(null);

  const start = async (org: string) => {
    setBusy(true);
    const r = await createEndpoints(api).sso.start(org);
    if (r.ok) return window.location.assign(r.data.url);
    setBusy(false);
    setProblem(errorMessage(r.error));
  };

  const message = "error" in entry ? entry.error : problem;
  return (
    <Dialog title="Single sign-on" isOpen onOpenChange={(o) => !o && close()}>
      {message ? (
        <div className="notice" role="alert">
          {message}
        </div>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={close}>Close</Button>
        {"org" in entry ? (
          <Button variant="primary" isDisabled={busy} onPress={() => void start(entry.org)}>
            Continue
          </Button>
        ) : null}
      </div>
    </Dialog>
  );
}
