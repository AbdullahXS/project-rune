/** Comments of earlier rounds, sorted by whether the part they are on has changed since. */
import { useQuery } from "@tanstack/react-query";
import type { Org } from "../../api/endpoints.ts";
import type { EarlierComment } from "../../api/production.ts";
import { keys, production, unwrap } from "../query.ts";
import { Load, Section } from "../ui.tsx";

const GROUPS = [
  { title: "Changed since", states: ["changed", "removed"] },
  { title: "Unchanged", states: ["unchanged"] },
  { title: "Not on a part", states: ["unplaced"] },
] as const;

export function EarlierComments({ org, reviewId }: { org: Org; reviewId: string }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "review", reviewId, "earlier"),
    queryFn: () => unwrap(production.reviews.earlierComments(org.id, reviewId)),
  });
  return (
    <Load query={query}>
      {(comments) =>
        comments.length === 0 ? null : (
          <Section title="Earlier comments">
            {GROUPS.map(({ title, states }) => {
              const some = comments.filter((c) => (states as readonly string[]).includes(c.state));
              return some.length ? <Group key={title} title={title} comments={some} /> : null;
            })}
          </Section>
        )
      }
    </Load>
  );
}

function Group({ title, comments }: { title: string; comments: EarlierComment[] }) {
  return (
    <section aria-label={title}>
      <h3>
        {title} ({comments.length})
      </h3>
      <ul className="bz-grants">
        {comments.map((c) => (
          <li key={c.id}>
            <span>
              {c.body}
              <small>
                {c.author_name} · round {c.round}
                {c.part ? ` · ${c.part}` : ""}
                {c.state === "removed" ? " · removed" : ""}
                {c.resolved ? " · resolved" : ""}
                {c.internal ? " · internal" : ""}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
