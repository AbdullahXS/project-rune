/** Licences of what is about to leave: which have ended, will soon, or were never written down. */

import { compositionContents, type RuneDocument } from "@rune/document";
import { Button as RacButton } from "react-aria-components";
import { dayOf, type LicenceFinding } from "../../licences/check.ts";
import { findingsFor } from "./check.ts";

const day = (until: string) =>
  new Date(`${until}T12:00:00`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const said = ({ kind, until }: LicenceFinding) =>
  kind === "unknown"
    ? "Licence unknown"
    : kind === "ended"
      ? `Ended on ${day(until ?? "")}`
      : `Ends on ${day(until ?? "")}`;

export function LicenceList({
  findings,
  onShow,
}: {
  findings: readonly LicenceFinding[];
  /** Leads to the places that use a file. Without it the names are plain text. */
  onShow?: ((assetId: string) => void) | undefined;
}) {
  if (!findings.length) return null;
  const urgent = findings.filter((f) => f.kind !== "unknown");
  const unknown = findings.filter((f) => f.kind === "unknown");
  const row = (finding: LicenceFinding) => (
    <li key={finding.assetId}>
      {onShow ? (
        <RacButton
          className="xp-lost"
          aria-label={`Show ${finding.name}, ${said(finding)}`}
          onPress={() => onShow(finding.assetId)}
        >
          {finding.name}
        </RacButton>
      ) : (
        <span>{finding.name}</span>
      )}
      <small>{said(finding)}</small>
    </li>
  );
  return (
    <section className="xp-check" aria-label="Licences">
      <h3>Licences</h3>
      {urgent.length > 0 ? <ul>{urgent.map(row)}</ul> : null}
      {unknown.length > 0 ? (
        <details open={unknown.length <= 3 && urgent.length === 0}>
          <summary>
            {unknown.length === 1 ? "1 file" : `${unknown.length} files`} without a licence
          </summary>
          <ul>{unknown.map(row)}</ul>
        </details>
      ) : null}
    </section>
  );
}

/**
 * The same for a film: everything in it, compositions and scenes inside it included. It shows
 * nothing while there is nothing to say, so it can stand in the export dialog as it is.
 */
export function CompositionLicences({
  doc,
  compositionId,
  onShow,
}: {
  /** The whole project: the films inside a film are looked up in it. */
  doc: RuneDocument;
  /** The film that is about to be exported. */
  compositionId: string;
  /** Leads to a file, for example after closing the dialog. Without it the names are plain text. */
  onShow?: ((assetId: string) => void) | undefined;
}) {
  const { assets } = compositionContents(doc, compositionId);
  const findings = findingsFor(doc, assets, dayOf(new Date()));
  return <LicenceList findings={findings} onShow={onShow} />;
}
