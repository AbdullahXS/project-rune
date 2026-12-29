/** Takes design tokens from a file, after showing what they would change. */
import type { RuneDocument } from "@rune/document";
import { useMemo, useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor } from "../store-context.tsx";
import { type ImportRow, importPlan } from "./import-plan.ts";
import { ErrorLine } from "./inputs.tsx";
import type { ReadFiles } from "./read-tokens.ts";
import { useDnaActions } from "./use-dna.ts";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A value in a few words, as a designer would say it. */
function said(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v === "number")) return value.join(", ");
    return (value as { x: number; y: number; blur: number; color: string }[])
      .map((l) => `${l.x} ${l.y} ${l.blur} ${l.color}`)
      .join(" + ");
  }
  const v = value as { value?: string; family?: string; font?: string; size?: number };
  if (v.value) return v.value;
  if (v.family) return v.family;
  const text = value as { font: string; size: number; weight: number; lineHeight: number };
  return `${text.font} ${text.size}, ${text.weight}, ${text.lineHeight}`;
}

function Value({ value }: { value: unknown }) {
  const text = said(value);
  return (
    <span className="dna-value">
      {/^#[0-9a-f]{3,8}$/i.test(text) ? (
        <span className="dna-value-chip" style={{ background: text }} aria-hidden />
      ) : null}
      {text}
    </span>
  );
}

const kindOf = (row: ImportRow) => (row.before === undefined ? "added" : "changed");

export function ImportTokens({ read, onClose }: { read: ReadFiles; onClose: () => void }) {
  const doc: RuneDocument = useEditor((s) => s.doc);
  const { run } = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  const plan = useMemo(() => importPlan(doc, read), [doc, read]);
  const added = plan.rows.filter((r) => kindOf(r) === "added").length;
  const take = () => {
    const problem = run(plan.ops, "Import design tokens");
    setError(problem);
    if (!problem) onClose();
  };
  return (
    <Dialog title="Import design tokens" isOpen onOpenChange={(o) => !o && onClose()} wide>
      {plan.rows.length ? (
        <>
          <p className="hint">
            {plural(added, "new value", "new values")},{" "}
            {plural(plan.rows.length - added, "change", "changes")}. Everything else stays.
          </p>
          <div className="dna-diff-wrap">
            <table className="dna-diff">
              <caption className="sr-only">What this file changes</caption>
              <thead>
                <tr>
                  <th scope="col">Token</th>
                  <th scope="col">Now</th>
                  <th scope="col">File</th>
                </tr>
              </thead>
              <tbody>
                {plan.rows.map((row) => (
                  <tr
                    key={`${row.where} ${row.mode ?? ""} ${said(row.after)}`}
                    data-change={kindOf(row)}
                  >
                    <th scope="row">
                      {row.where}
                      {row.mode ? ` in ${row.mode}` : ""}
                    </th>
                    <td>{row.before === undefined ? "New" : <Value value={row.before} />}</td>
                    <td>
                      {row.after === undefined ? "As the first mode" : <Value value={row.after} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p>
          {read.tokens.length ? "Already matches. Nothing would change." : "Nothing to take in."}
        </p>
      )}
      {plan.left.length ? (
        <details className="dna-left">
          <summary>{plural(plan.left.length, "entry", "entries")} left out</summary>
          <ul>
            {plan.left.map((l) => (
              <li key={`${l.from} ${l.why}`}>
                <strong>{l.from}</strong>: {l.why}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <ErrorLine message={error} />
      <div className="dialog-actions">
        <Button variant="ghost" onPress={onClose}>
          Cancel
        </Button>
        <Button variant="primary" isDisabled={plan.ops.length === 0} onPress={take}>
          Import
        </Button>
      </div>
    </Dialog>
  );
}
