/** Comments of earlier rounds, what changed about their parts since, and what else changed. */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../api/client.ts";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { ReviewDetail } from "../../api/production.ts";
import { Earlier } from "../../share/viewer/Earlier.tsx";
import { openDocument } from "../../share/viewer/page-html.ts";
import { CannotShow, useDesign } from "../../share/viewer/use-design.ts";
import { keys, production, unwrap } from "../query.ts";
import { Load, Section } from "../ui.tsx";

/** The files of a project, by hash. */
export const projectFile = (projectId: string) => async (sha256: string) => {
  const r = await api.projects.getAsset(projectId, sha256);
  return r.ok ? r.data : null;
};

export function EarlierComments({ org, review }: { org: Org; review: ReviewDetail }) {
  const query = useQuery({
    queryKey: keys.of(org.id, "review", review.id, "earlier"),
    queryFn: () => unwrap(production.reviews.earlierComments(org.id, review.id)),
  });
  const document = useQuery({
    queryKey: keys.of(org.id, "review", review.id, "document"),
    queryFn: () => unwrap(production.reviews.document(org.id, review.id)),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const source = useMemo(
    () => ({
      open: async (id: string) => {
        const r = await production.reviews.document(org.id, id);
        if (!r.ok) throw new CannotShow(errorMessage(r.error));
        return openDocument(r.data.document, projectFile(review.project_id));
      },
    }),
    [org.id, review.project_id],
  );
  const raw = document.data?.document;
  const open = useMemo(
    () => (raw ? () => openDocument(raw, projectFile(review.project_id)) : null),
    [raw, review.project_id],
  );
  const { design } = useDesign(open);
  return (
    <Load query={query}>
      {({ since, entries, others, total }) =>
        since === null ? null : (
          <Section title={entries.length ? "Earlier comments" : `Since round ${since}`}>
            <Earlier
              entries={entries}
              others={others}
              total={total}
              now={design ? { round: review.round, design } : null}
              source={source}
              detailsOf={(c) =>
                [` · ${c.author_name}`, c.resolved && " · resolved", c.internal && " · internal"]
                  .filter(Boolean)
                  .join("")
              }
            />
          </Section>
        )
      }
    </Load>
  );
}
