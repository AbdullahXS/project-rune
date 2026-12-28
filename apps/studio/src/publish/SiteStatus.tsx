/** Is the site up, which links lead nowhere, which licences have run out. Looked at on request. */
import { useState } from "react";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { Button } from "../ui/primitives.tsx";
import { publishing, refusal, type SiteCheck } from "./api.ts";
import { licences, today } from "./licences.ts";

const PROBLEM = { missing: "Missing", error: "Error", no_answer: "No answer" } as const;

export function SiteStatus({ id, live }: { id: string; live: boolean }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const [found, setFound] = useState<SiteCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = licences(doc, today());

  const check = async () => {
    setBusy(true);
    setError(null);
    const r = await publishing.check(id);
    setBusy(false);
    if (r.ok) setFound(r.data);
    else setError(refusal(r.error));
  };
  const setUntil = (assetId: string, until: string) => {
    const asset = store.getState().doc.assets[assetId];
    if (!asset || !("credit" in asset) || !asset.credit) return;
    const { until: _old, ...credit } = asset.credit;
    store.getState().dispatch(
      [
        {
          type: "asset.replace",
          params: { asset: { ...asset, credit: until ? { ...credit, until } : credit } },
        },
      ],
      { label: "Licence end" },
    );
  };

  return (
    <>
      {live ? (
        <div className="publish-row">
          <Button variant="ghost" isDisabled={busy} onPress={() => void check()}>
            {busy ? "Checking…" : "Check"}
          </Button>
        </div>
      ) : (
        <p className="publish-muted">Not published</p>
      )}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {found ? (
        <>
          <p role="status">
            {[
              found.up ? "Up" : "Server not answering",
              `${found.checked} links checked`,
              ...(found.not_checked ? [`${found.not_checked} not checked`] : []),
              ...(found.problems.length ? [] : ["none broken"]),
            ].join(" · ")}
          </p>
          <ul className="publish-versions" aria-label="Broken links">
            {found.problems.map((p) => (
              <li key={`${p.page} ${p.link}`}>
                <span>{`${p.page} → ${p.link}`}</span>
                <small>{PROBLEM[p.problem]}</small>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {list.length ? (
        <ul className="publish-versions" aria-label="Licences">
          {list.map((l) => (
            <li key={l.assetId}>
              <span>{`${l.name} · ${l.licence}`}</span>
              {l.expired ? <small className="field-error">Run out</small> : null}
              <input
                className="input"
                type="date"
                aria-label={`Licence of ${l.name} ends`}
                value={l.until}
                onChange={(e) => setUntil(l.assetId, e.target.value)}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
