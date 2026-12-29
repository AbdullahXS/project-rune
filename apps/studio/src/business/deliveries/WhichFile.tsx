/** Drop or choose any file and learn whether it was delivered. Only its hash leaves the device. */
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { FoundFile } from "../../api/production.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { production } from "../query.ts";
import { href } from "../route.ts";
import { formatDate, Notice } from "../ui.tsx";
import { fileHash } from "./hash.ts";

const STATE = {
  current: "Design unchanged",
  changed: "Design changed since",
  replaced: "Replaced",
};

function Found({ org, file }: { org: Org; file: FoundFile }) {
  const version = [
    file.project_name,
    file.version_at && `version of ${new Date(file.version_at).toLocaleString()}`,
    file.review_round && `approved in round ${file.review_round}`,
  ].filter(Boolean);
  return (
    <li>
      <span>
        <a href={href(org.id, "deliveries", file.delivery_id)}>{file.title}</a>
        <small>
          {file.sent_at ? `Sent ${formatDate(file.sent_at)}` : "Not sent"}
          {file.item_id ? ` · ${file.path}` : " · the whole download"}
        </small>
        {file.recipients.length ? (
          <small>To {file.recipients.map((p) => p.name || p.email).join(", ")}</small>
        ) : null}
        {version.length ? <small>From {version.join(" · ")}</small> : null}
        {file.state && file.status === "sent" ? <small>{STATE[file.state]}</small> : null}
        {file.newer ? (
          <small>
            <strong>Newer: </strong>
            <a href={href(org.id, "deliveries", file.newer.id)}>{file.newer.title}</a>
            {` · ${formatDate(file.newer.sent_at)}`}
          </small>
        ) : null}
      </span>
    </li>
  );
}

export function WhichFile({ org, onClose }: { org: Org; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ name: string; found: FoundFile[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const check = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const got = await production.deliveries.find(org.id, await fileHash(file));
      if (!got.ok) throw new Error(errorMessage(got.error));
      setResult({ name: file.name, found: got.data });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The file couldn't be read.");
    }
    setBusy(false);
  };

  return (
    <Dialog title="Which file?" isOpen onOpenChange={(o) => !o && onClose()}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is a second way; the input inside is the first */}
      <div
        className="bz-dropzone"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void check(e.dataTransfer.files[0]);
        }}
      >
        <label>
          Drop or choose a file
          <input
            type="file"
            onChange={(e) => {
              void check(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {busy ? <p role="status">Checking…</p> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      {result ? (
        <section aria-label="Result" aria-live="polite">
          <p>
            <strong>{result.name}</strong>
          </p>
          {result.found.length === 0 ? (
            <p>Not found in your deliveries</p>
          ) : (
            <ul className="bz-grants">
              {result.found.map((f) => (
                <Found key={`${f.delivery_id}:${f.item_id}`} org={org} file={f} />
              ))}
            </ul>
          )}
        </section>
      ) : null}
      <div className="dialog-actions">
        <Button onPress={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
