/** Share links of a review or a delivery: make, list, revoke. */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { IssuedLinks } from "../parts.tsx";
import { keys, production, queryClient, unwrap, useAction } from "../query.ts";
import { Check, FormDialog, formatDate, Load, Notice, Select } from "../ui.tsx";

type Permission = "view" | "comment" | "approve" | "download";

const CHOICES: Record<"review" | "delivery", [Permission, string][]> = {
  review: [
    ["comment", "Comment"],
    ["approve", "Approve or request changes"],
  ],
  delivery: [["download", "Download the files and confirm receipt"]],
};

function NewLink({
  org,
  target,
  onClose,
  onMade,
}: {
  org: Org;
  target: { kind: "review" | "delivery"; id: string };
  onClose: () => void;
  onMade: (link: { who: string; token: string; emailed: boolean }) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [days, setDays] = useState("14");
  const [allowed, setAllowed] = useState<Permission[]>(CHOICES[target.kind].map(([p]) => p));
  return (
    <FormDialog
      title="New client link"
      submitLabel="Create link"
      onClose={onClose}
      canSubmit={!passcode || passcode.length >= 6}
      onSubmit={async () => {
        const body = {
          permissions: ["view" as const, ...allowed],
          expires_in_days: Number(days),
          recipient_name: name.trim(),
          recipient_email: email.trim() || null,
          passcode: passcode || null,
        };
        const r =
          target.kind === "review"
            ? await production.reviews.link(org.id, target.id, body)
            : await production.deliveries.link(org.id, target.id, body);
        if (!r.ok) return errorMessage(r.error);
        // A review from before clients had a view of their own gets one now.
        void queryClient.invalidateQueries({ queryKey: keys.of(org.id, "reviews", "waiting") });
        onMade({
          who: r.data.recipient_email || r.data.recipient_name || "Anyone with the link",
          token: r.data.token,
          emailed: r.data.email_queued,
        });
        return null;
      }}
    >
      <TextField label="Recipient name (optional)" value={name} onChange={setName} autoFocus />
      <TextField
        label="Recipient email (optional)"
        type="email"
        value={email}
        onChange={setEmail}
      />
      <fieldset className="bz-fieldset">
        <legend>Besides looking, they may</legend>
        {CHOICES[target.kind].map(([permission, label]) => (
          <Check
            key={permission}
            label={label}
            checked={allowed.includes(permission)}
            onChange={(on) =>
              setAllowed((a) => (on ? [...a, permission] : a.filter((p) => p !== permission)))
            }
          />
        ))}
      </fieldset>
      <TextField
        label="Passcode (optional, 6 or more)"
        value={passcode}
        onChange={setPasscode}
        maxLength={128}
      />
      <Select
        label="Expires after"
        value={days}
        onChange={setDays}
        options={["1", "7", "14", "30", "90"].map((d) => ({
          value: d,
          label: d === "1" ? "1 day" : `${d} days`,
        }))}
      />
    </FormDialog>
  );
}

export function Sharing({
  org,
  target,
}: {
  org: Org;
  target: { kind: "review" | "delivery"; id: string };
}) {
  const key = keys.of(org.id, "links", target.id);
  const links = useQuery({
    queryKey: key,
    queryFn: () =>
      unwrap(
        target.kind === "review"
          ? production.reviews.links(org.id, target.id)
          : production.deliveries.links(org.id, target.id),
      ),
  });
  const action = useAction(key);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<{ who: string; token: string; emailed: boolean } | null>(null);
  return (
    <>
      {action.error ? <Notice tone="error">{action.error}</Notice> : null}
      <Load query={links}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">No links</p>
          ) : (
            <ul className="bz-grants">
              {list.map((l) => {
                const dead = Boolean(l.revoked_at) || new Date(l.expires_at) < new Date();
                const who = l.recipient_name || l.recipient_email || "Anyone with the link";
                return (
                  <li key={l.id} data-muted={dead || undefined}>
                    <span>
                      {who}
                      <small>
                        {l.permissions.join(", ")}
                        {l.has_passcode ? " · passcode" : ""} ·{" "}
                        {l.revoked_at
                          ? "revoked"
                          : `${dead ? "expired" : "expires"} ${formatDate(l.expires_at)}`}
                        {l.last_used_at
                          ? ` · last opened ${formatDate(l.last_used_at)}`
                          : " · not opened yet"}
                      </small>
                    </span>
                    {dead ? null : (
                      <Button
                        variant="ghost"
                        aria-label={`Revoke link for ${who}`}
                        onPress={() => void action.run(() => production.revokeLink(org.id, l.id))}
                      >
                        Revoke
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        }
      </Load>
      <div className="bz-row">
        <Button onPress={() => setCreating(true)}>New link</Button>
      </div>
      {creating ? (
        <NewLink
          org={org}
          target={target}
          onClose={() => setCreating(false)}
          onMade={(link) => {
            setMade(link);
            void action.run(async () => ({ ok: true, data: null }));
          }}
        />
      ) : null}
      {made ? <IssuedLinks links={[made]} onClose={() => setMade(null)} /> : null}
    </>
  );
}
