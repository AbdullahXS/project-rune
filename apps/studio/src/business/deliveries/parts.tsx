/** Small pieces of the lists of delivered files. */
import type { ContentChange, FoundContent, OutdatedFile } from "../../api/production.ts";
import { formatDate } from "../ui.tsx";

const HEX = /^#[0-9a-f]{3,8}$/i;

/** A value of a design; a colour is shown as well as named. */
function Value({ children }: { children: string }) {
  return (
    <span className="bz-value">
      {HEX.test(children) ? (
        <span className="bz-swatch" style={{ background: children }} aria-hidden />
      ) : null}
      {children}
    </span>
  );
}

const SHOWN = 3;

export function Changes({ changes }: { changes: ContentChange[] }) {
  return (
    <ul className="bz-changes">
      {changes.slice(0, SHOWN).map((c, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a list that is only read
        <li key={n}>
          <del>
            <Value>{c.from_value}</Value>
          </del>
          {c.to_value === null ? (
            <span>removed</span>
          ) : (
            <ins>
              <Value>{c.to_value}</Value>
            </ins>
          )}
        </li>
      ))}
      {changes.length > SHOWN ? <li>{changes.length - SHOWN} more</li> : null}
    </ul>
  );
}

export function Matches({ found }: { found: FoundContent[] }) {
  if (found.length === 0) return null;
  return (
    <ul className="bz-changes" aria-label="Found in it">
      {found.map((f, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a list that is only read
        <li key={n}>
          <Value>{f.label}</Value>
        </li>
      ))}
    </ul>
  );
}

type Sent = Pick<OutdatedFile, "client" | "recipients" | "sent_at">;

/** Who has the file since when. */
export const sentTo = (file: Sent) =>
  [file.client, file.recipients.map((r) => r.name || r.email).join(", "), formatDate(file.sent_at)]
    .filter(Boolean)
    .join(" · ");
