/** Every link of the organisation that still opens something for a client, with who made it. */
import { useQuery } from "@tanstack/react-query";
import type { Member, Org } from "../../api/endpoints.ts";
import type { OpenLink } from "../../api/production.ts";
import { Button } from "../../ui/primitives.tsx";
import { keys, production, unwrap, useAction } from "../query.ts";
import { href } from "../route.ts";
import { formatDate, Load, Notice } from "../ui.tsx";

export const openLinksKey = (orgId: string) => keys.of(orgId, "open-links");

const useOpenLinks = (orgId: string) =>
  useQuery({
    queryKey: openLinksKey(orgId),
    queryFn: () => unwrap(production.openLinks(orgId)),
  });

export const linkFor = (l: OpenLink) =>
  l.recipient_name || l.recipient_email || "Anyone with the link";

const GONE = { active: "", suspended: " (suspended)", left: " (no longer here)" };

export function OpenLinks({ org }: { org: Org }) {
  const links = useOpenLinks(org.id);
  const end = useAction(openLinksKey(org.id), keys.of(org.id, "links"));
  return (
    <>
      {end.error ? <Notice tone="error">{end.error}</Notice> : null}
      <Load query={links}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">No links are open.</p>
          ) : (
            <ul className="bz-grants">
              {list.map((l) => (
                <li key={l.id}>
                  <span>
                    <a
                      href={href(
                        org.id,
                        l.kind === "review" ? "reviews" : "deliveries",
                        l.target_id,
                      )}
                    >
                      {l.title}
                    </a>
                    <small>
                      {linkFor(l)} · {l.client_name ?? l.workspace_name}
                    </small>
                    <small>
                      Made by {l.maker.name}
                      {GONE[l.maker.status]} ·{" "}
                      {l.last_used_at
                        ? `last opened ${formatDate(l.last_used_at)}`
                        : "not opened yet"}{" "}
                      · expires {formatDate(l.expires_at)}
                    </small>
                  </span>
                  <Button
                    variant="ghost"
                    isDisabled={end.busy}
                    aria-label={`End the link to ${l.title} for ${linkFor(l)}`}
                    onPress={() => void end.run(() => production.revokeLink(org.id, l.id))}
                  >
                    End
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Load>
    </>
  );
}

/** What a member leaves open, for the question asked before removing them. */
export function useLinksOf(orgId: string, member: Member) {
  const links = useOpenLinks(orgId);
  return {
    known: !links.isPending,
    failed: links.isError,
    list: links.data?.filter((l) => l.maker.id === member.user_id) ?? [],
  };
}
