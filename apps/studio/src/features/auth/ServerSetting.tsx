import { useState } from "react";
import { api } from "../../api/client.ts";
import { apiBase, findApi, parseServer, saveServer } from "../../api/server.ts";
import { Button, TextField } from "../../ui/primitives.tsx";

/** Desktop only: which Rune server to sign in to. The browser version always uses its own site. */
export function ServerSetting() {
  const current = apiBase();
  const [editing, setEditing] = useState(current === null);
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!editing && current)
    return (
      <div className="row">
        <span className="hint">Server: {new URL(current).host}</span>
        <Button variant="ghost" onPress={() => setEditing(true)}>
          Change server
        </Button>
      </div>
    );

  const connect = async () => {
    if (!parseServer(value)) return setError("Enter an address that starts with https://.");
    setBusy(true);
    setError(null);
    const found = await findApi(value);
    if (!found) {
      setBusy(false);
      return setError("No Rune server answered at this address.");
    }
    // Sign out first, so the stored token is never sent to a different server.
    if (found !== current) await api.logout();
    saveServer(found);
    window.location.reload();
  };

  return (
    <div className="row" style={{ alignItems: "flex-end" }}>
      <TextField
        label="Server address"
        hint="For example https://studio.example.com"
        value={value}
        onChange={setValue}
        error={error}
      />
      <Button onPress={() => void connect()} isDisabled={busy || !value.trim()}>
        {busy ? "Checking…" : "Connect"}
      </Button>
    </div>
  );
}
