/** Drop or choose any file and learn whether it was delivered. Only its hash leaves the device. */
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { FoundFile } from "../../api/production.ts";
import FileQuestion from "../../exports/WhichFile.tsx";
import { production } from "../query.ts";
import { href } from "../route.ts";
import { formatDate } from "../ui.tsx";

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

/** Besides the list on this device, the deliveries of the organisation. */
export function WhichFile({ org, onClose }: { org: Org; onClose: () => void }) {
  const deliveries = async (sha256: string) => {
    const got = await production.deliveries.find(org.id, sha256);
    if (!got.ok) throw new Error(errorMessage(got.error));
    if (got.data.length === 0) return <p>Not found in your deliveries</p>;
    return (
      <ul className="bz-grants">
        {got.data.map((f) => (
          <Found key={`${f.delivery_id}:${f.item_id}`} org={org} file={f} />
        ))}
      </ul>
    );
  };
  return <FileQuestion onClose={onClose} deliveries={deliveries} />;
}
