/** Licences in delivered files that somebody has to look at: unknown, ended, or ending soon. */
import type { DeliveryItem } from "../../api/production.ts";
import { TextField } from "../../ui/primitives.tsx";
import { formatDate, Notice } from "../ui.tsx";

type Finding = DeliveryItem["licences"][number];

const said = ({ kind, until }: Finding) =>
  kind === "unknown"
    ? "Licence unknown"
    : `${kind === "ended" ? "Licence ended" : "Licence ends"} ${until ? formatDate(`${until}T00:00`) : ""}`;

/** What needs a reason before it is sent. A file that is sent on as it was has been asked about. */
export const openLicences = (items: DeliveryItem[]) =>
  items.flatMap((item) =>
    item.licences
      .filter((l) => l.kind === "ended" || (l.kind === "unknown" && !item.carried))
      .map((finding) => ({ item, finding })),
  );

/** The same picture in many files is one line. */
function linesOf(items: DeliveryItem[]) {
  const lines = new Map<string, { finding: Finding; files: string[] }>();
  for (const { item, finding } of openLicences(items)) {
    const key = `${finding.kind} ${finding.until} ${finding.name}`;
    const line = lines.get(key) ?? { finding, files: [] };
    line.files.push(item.name);
    lines.set(key, line);
  }
  return [...lines];
}

/** Why files are sent although something is open, and what that is. */
export function SendingAnyway({
  items,
  unapproved,
  reason,
  onReason,
}: {
  items: DeliveryItem[];
  unapproved: number;
  reason: string;
  onReason: (reason: string) => void;
}) {
  const lines = linesOf(items);
  if (!unapproved && !lines.length) return null;
  return (
    <>
      {unapproved ? (
        <Notice tone="error">
          {unapproved === 1 ? "1 file is" : `${unapproved} files are`} not approved. The manifest
          will say so.
        </Notice>
      ) : null}
      {lines.length ? (
        <section aria-label="Licences to check">
          <ul className="bz-made">
            {lines.map(([key, { finding, files }]) => (
              <li key={key}>
                {finding.name}
                <small>
                  <strong>{said(finding)}</strong> · {files.slice(0, 3).join(", ")}
                  {files.length > 3 ? ` and ${files.length - 3} more` : ""}
                </small>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <TextField
        label="Why send it anyway?"
        multiline
        value={reason}
        onChange={onReason}
        maxLength={1000}
      />
    </>
  );
}

/** Of a file that was sent. What was unknown then was asked about then. */
export function LicenceNote({ item }: { item: DeliveryItem }) {
  const [first, ...more] = item.licences.filter((l) => l.kind !== "unknown");
  if (!first) return null;
  return (
    <small>
      <strong>{said(first)}</strong> · {first.name}
      {more.length ? ` · ${more.length} more` : ""}
    </small>
  );
}
