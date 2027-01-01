import { useState } from "react";
import type { Member, Org } from "../../api/endpoints.ts";
import { endpoints, type useAction } from "../query.ts";
import { Check, FormDialog } from "../ui.tsx";
import { linkFor, useLinksOf } from "./OpenLinks.tsx";

/** Their links for clients outlast them unless somebody ends them, so that is asked here. */
export function RemoveMember({
  org,
  member,
  change,
  onClose,
}: {
  org: Org;
  member: Member;
  change: ReturnType<typeof useAction>;
  onClose: () => void;
}) {
  const [end, setEnd] = useState(false);
  const links = useLinksOf(org.id, member);
  const n = links.list.length;
  return (
    <FormDialog
      title={`Remove ${member.display_name || member.email}?`}
      submitLabel="Remove"
      danger
      canSubmit={links.known}
      onSubmit={async () => {
        // Nothing was asked: the server tells the owners if there is a link after all.
        const what = end ? "end" : n ? "keep" : undefined;
        await change.run(() => endpoints.members.remove(org.id, member.user_id, what));
        return null;
      }}
      onClose={onClose}
    >
      <p>They lose access to {org.name}. What they made stays with the organisation.</p>
      {links.failed ? (
        <p>Links they made for clients couldn't be listed. They stay open.</p>
      ) : n ? (
        <div>
          <p>
            {n === 1
              ? "A link they made still opens for a client:"
              : `${n} links they made still open for clients:`}
          </p>
          <ul className="bz-plain bz-checks">
            {links.list.map((l) => (
              <li key={l.id}>
                {l.title}
                <small>{linkFor(l)}</small>
              </li>
            ))}
          </ul>
          <Check
            label={n === 1 ? "End this link" : "End these links"}
            hint={`Otherwise ${n === 1 ? "the client can go on, and you can end it" : "clients can go on, and you can end them"} later under Open links.`}
            checked={end}
            onChange={setEnd}
          />
        </div>
      ) : null}
    </FormDialog>
  );
}
