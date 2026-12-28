/** Reviews: the list, and one review with the frozen design, pins, decisions and rounds. */
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "../../api/client.ts";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { Review, ReviewDetail } from "../../api/production.ts";
import { DesignViewer, type Spot } from "../../share/viewer/DesignViewer.tsx";
import { type NewComment, Threads, threads } from "../../share/viewer/Threads.tsx";
import { useSnapshot } from "../../share/viewer/use-snapshot.ts";
import { useSession } from "../../sync/hooks.ts";
import { useLive } from "../../sync/presence.ts";
import { Button, Dialog, MenuItem, TextField } from "../../ui/primitives.tsx";
import { Sharing } from "../deliveries/Sharing.tsx";
import type { SectionProps } from "../nav.ts";
import { IssuedLinks } from "../parts.tsx";
import {
  keys,
  production,
  unwrap,
  useAction,
  useMembers,
  useOrgProjects,
  useWorkspaces,
} from "../query.ts";
import { go, href } from "../route.ts";
import {
  Empty,
  Failed,
  formatDate,
  Load,
  Loading,
  More,
  Notice,
  Page,
  Section,
  Select,
  Tools,
} from "../ui.tsx";
import { canEdit, isStaff, memberName, REVIEW_STATUS, shortDay } from "../work.ts";
import { EarlierComments } from "./EarlierComments.tsx";
import StartReview from "./StartReview.tsx";

function ReviewList({ org }: { org: Org }) {
  const [status, setStatus] = useState("open");
  const [starting, setStarting] = useState(false);
  const [project, setProject] = useState("");
  const [picking, setPicking] = useState(false);
  const projects = useOrgProjects(org.id);
  const workspaces = useWorkspaces(org.id);
  const query = useInfiniteQuery({
    queryKey: keys.of(org.id, "reviews", "list", status),
    queryFn: ({ pageParam }) =>
      unwrap(
        production.reviews.list(org.id, {
          ...(status && { status: status as Review["status"] }),
          ...(pageParam && { cursor: pageParam }),
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.items);
  const editable = (projects.data ?? []).filter(
    (p) => p.workspace_id && canEdit(workspaces.data, p.workspace_id),
  );
  const chosen = editable.find((p) => p.id === project);
  return (
    <Page
      title="Reviews"
      actions={
        isStaff(org) && editable.length ? (
          <Button variant="primary" onPress={() => setPicking(true)}>
            Start review
          </Button>
        ) : null
      }
    >
      <Tools>
        <Select
          hideLabel
          label="Review status"
          value={status}
          onChange={setStatus}
          options={[
            ...Object.entries(REVIEW_STATUS).map(([value, label]) => ({ value, label })),
            { value: "", label: "All reviews" },
          ]}
        />
      </Tools>
      {!items ? (
        query.error ? (
          <Failed error={query.error} retry={() => void query.refetch()} />
        ) : (
          <Loading />
        )
      ) : items.length === 0 ? (
        <Empty title={status === "open" ? "Nothing waiting for review" : "No reviews here"} />
      ) : (
        <table className="bz-table">
          <thead>
            <tr>
              <th scope="col">Review</th>
              <th scope="col" className="bz-wide">
                Respond by
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.id}>
                <td>
                  <a className="bz-primary" href={href(org.id, "reviews", r.id)}>
                    {r.title}
                  </a>
                  <small>
                    Round {r.round} · started {formatDate(r.created_at)}
                  </small>
                </td>
                <td className="bz-wide">{shortDay(r.due_date)}</td>
                <td>{REVIEW_STATUS[r.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {query.hasNextPage ? (
        <div className="bz-more">
          <Button onPress={() => void query.fetchNextPage()}>Load more</Button>
        </div>
      ) : null}
      {picking ? (
        <Dialog title="Review which project?" isOpen onOpenChange={(o) => !o && setPicking(false)}>
          <Select
            label="Project"
            value={project}
            onChange={setProject}
            options={[
              { value: "", label: "Choose…" },
              ...editable.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <div className="dialog-actions">
            <Button onPress={() => setPicking(false)}>Cancel</Button>
            <Button
              variant="primary"
              isDisabled={!chosen}
              onPress={() => {
                setPicking(false);
                setStarting(true);
              }}
            >
              Continue
            </Button>
          </div>
        </Dialog>
      ) : null}
      {starting && chosen ? (
        <StartReview
          org={org}
          projectId={chosen.id}
          defaultTitle={chosen.name}
          onClose={() => setStarting(false)}
          onStarted={(id) => go(org.id, "reviews", id)}
        />
      ) : null}
    </Page>
  );
}

/** One round's design, with its comments. Used alone and side by side. */
function Round({
  org,
  review,
  compare,
}: {
  org: Org;
  review: ReviewDetail;
  /** Read-only second column. */
  compare?: boolean;
}) {
  const userId = useSession().user?.id;
  const live = useLive();
  const workspaces = useWorkspaces(org.id);
  const document = useQuery({
    queryKey: keys.of(org.id, "review", review.id, "document"),
    queryFn: () => unwrap(production.reviews.document(org.id, review.id)),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const key = keys.of(org.id, "review", review.id, "comments");
  const comments = useQuery({
    queryKey: key,
    queryFn: () => unwrap(production.reviews.comments(org.id, review.id)),
    refetchInterval: review.status === "open" && !live ? 20_000 : false,
  });
  const action = useAction(key);
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState<Spot | null>(null);
  const snapshot = useSnapshot(document.data?.document, async (sha) => {
    const r = await api.projects.getAsset(review.project_id, sha);
    return r.ok ? r.data : null;
  });

  const list = useMemo(
    () => (comments.data ?? []).map((c) => ({ ...c, mine: c.author_id === userId })),
    [comments.data, userId],
  );
  const pins = useMemo(
    () => threads(list).map(({ root, number }) => ({ ...root, label: number })),
    [list],
  );
  const writable = !compare && review.status !== "superseded" && review.status !== "cancelled";
  const moderate = isStaff(org) && canEdit(workspaces.data, review.workspace_id);

  const add = async (c: NewComment) => {
    const r = await production.reviews.comment(org.id, review.id, {
      body: c.body,
      parent_id: c.parent_id,
      internal: c.internal,
      page_id: c.spot?.page_id ?? null,
      node_id: c.spot?.node_id ?? null,
      x: c.spot?.x ?? null,
      y: c.spot?.y ?? null,
    });
    if (!r.ok) return errorMessage(r.error);
    await comments.refetch();
    return null;
  };

  return (
    <div className={compare ? "bz-round" : "bz-review"}>
      <div>
        {compare ? (
          <h2 className="bz-round-title">
            Round {review.round} · {REVIEW_STATUS[review.status]}
          </h2>
        ) : null}
        {document.error ? (
          <Failed error={document.error} retry={() => void document.refetch()} />
        ) : snapshot.doc ? (
          <DesignViewer
            doc={snapshot.doc}
            assetUrl={snapshot.assetUrl}
            label={`Round ${review.round}`}
            pins={pins}
            activeId={active}
            onSelect={setActive}
            onPlace={writable ? setDraft : undefined}
            draft={draft}
          />
        ) : snapshot.problem ? (
          <Notice tone="error">{snapshot.problem}</Notice>
        ) : (
          <Loading label="Loading the design…" />
        )}
      </div>
      <section aria-label={`Comments of round ${review.round}`}>
        {action.error ? <Notice tone="error">{action.error}</Notice> : null}
        <Load query={comments}>
          {() => (
            <Threads
              comments={list}
              activeId={active}
              onSelect={setActive}
              draft={draft}
              onDiscardDraft={() => setDraft(null)}
              internalOption={isStaff(org)}
              onAdd={writable ? add : undefined}
              onResolve={
                writable && moderate
                  ? (id, resolved) =>
                      void action.run(() =>
                        production.reviews.resolve(org.id, review.id, id, resolved),
                      )
                  : undefined
              }
              onEdit={
                writable
                  ? async (id, body) => {
                      const r = await production.reviews.editComment(org.id, review.id, id, body);
                      if (!r.ok) return errorMessage(r.error);
                      await comments.refetch();
                      return null;
                    }
                  : undefined
              }
              onDelete={
                writable
                  ? (id) =>
                      void action.run(() => production.reviews.removeComment(org.id, review.id, id))
                  : undefined
              }
            />
          )}
        </Load>
      </section>
    </div>
  );
}

function ReviewPage({ org, reviewId }: { org: Org; reviewId: string }) {
  const userId = useSession().user?.id;
  const client = useQueryClient();
  const workspaces = useWorkspaces(org.id);
  const members = useMembers(org.id, isStaff(org));
  const review = useQuery({
    queryKey: keys.of(org.id, "review", reviewId),
    queryFn: () => unwrap(production.reviews.get(org.id, reviewId)),
  });
  const projectId = review.data?.project_id;
  const rounds = useQuery({
    queryKey: keys.of(org.id, "reviews", { project_id: projectId }),
    queryFn: () => unwrap(production.reviews.list(org.id, { project_id: projectId as string })),
    enabled: Boolean(projectId),
  });
  const [compareId, setCompareId] = useState("");
  const other = useQuery({
    queryKey: keys.of(org.id, "review", compareId),
    queryFn: () => unwrap(production.reviews.get(org.id, compareId)),
    enabled: Boolean(compareId),
  });
  const action = useAction(keys.org(org.id));
  const [note, setNote] = useState("");
  // Links of a new round are shown before moving to it: they can't be shown again.
  const [issued, setIssued] = useState<{
    next: string;
    links: { who: string; token: string; emailed: boolean }[];
  } | null>(null);

  return (
    <Load query={review}>
      {(r) => {
        const staff = isStaff(org);
        const manage = staff && canEdit(workspaces.data, r.workspace_id);
        const me = r.reviewers.find((x) => x.user_id === userId);
        const others = (rounds.data?.items ?? []).filter((x) => x.id !== r.id);
        const next = others.find((x) => x.previous_id === r.id);
        const decide = async (decision: "approved" | "changes_requested") => {
          const done = await action.run(() =>
            production.reviews.decide(org.id, r.id, decision, note.trim()),
          );
          if (done) setNote("");
        };
        const name = (reviewerId: string) =>
          r.reviewers.find((x) => x.id === reviewerId)?.name || "A reviewer";
        return (
          <Page
            title={r.title}
            back={{ href: href(org.id, "reviews"), label: "Reviews" }}
            context={
              <>
                Round {r.round} · {REVIEW_STATUS[r.status]}
                {r.due_date ? ` · respond by ${shortDay(r.due_date)}` : ""}
                {staff && r.job_id ? (
                  <>
                    {" · "}
                    <a href={href(org.id, "production", r.job_id)}>Job</a>
                  </>
                ) : null}
              </>
            }
            actions={
              <>
                {others.length ? (
                  <Select
                    hideLabel
                    label="Compare with"
                    value={compareId}
                    onChange={setCompareId}
                    options={[
                      { value: "", label: "Compare rounds…" },
                      ...others.map((x) => ({ value: x.id, label: `Round ${x.round}` })),
                    ]}
                  />
                ) : null}
                {manage && r.status === "open" ? (
                  <More label="More">
                    <MenuItem
                      id="cancel"
                      onAction={() =>
                        void action.run(() => production.reviews.cancel(org.id, r.id))
                      }
                    >
                      Cancel review
                    </MenuItem>
                  </More>
                ) : null}
                {manage && !next && r.status !== "cancelled" ? (
                  <Button
                    onPress={async () => {
                      const made = await action.run(() =>
                        production.reviews.newRound(org.id, r.id, {}),
                      );
                      if (!made) return;
                      await client.invalidateQueries({ queryKey: keys.org(org.id) });
                      if (made.data.links.length === 0) return go(org.id, "reviews", made.data.id);
                      setIssued({
                        next: made.data.id,
                        links: made.data.links.map((l) => ({
                          who: l.recipient_email,
                          token: l.token,
                          emailed: l.email_queued,
                        })),
                      });
                    }}
                  >
                    New round
                  </Button>
                ) : null}
              </>
            }
          >
            {action.error ? <Notice tone="error">{action.error}</Notice> : null}
            {next ? (
              <Notice>
                A newer round exists:{" "}
                <a href={href(org.id, "reviews", next.id)}>open round {next.round}</a>.
              </Notice>
            ) : null}
            {compareId && other.data ? (
              <div className="bz-compare">
                <Round org={org} review={other.data} compare />
                <Round key={r.id} org={org} review={r} compare />
              </div>
            ) : (
              <Round key={r.id} org={org} review={r} />
            )}

            {r.previous_id ? <EarlierComments org={org} reviewId={r.id} /> : null}

            {me && r.status === "open" ? (
              <Section title="Your decision">
                <div className="bz-form bz-narrow">
                  <TextField
                    label="Note (required when asking for changes)"
                    multiline
                    value={note}
                    onChange={setNote}
                    maxLength={5000}
                  />
                  <div className="bz-row">
                    <Button
                      variant="primary"
                      isDisabled={action.busy}
                      onPress={() => void decide("approved")}
                    >
                      Approve
                    </Button>
                    <Button
                      isDisabled={action.busy || !note.trim()}
                      onPress={() => void decide("changes_requested")}
                    >
                      Request changes
                    </Button>
                  </div>
                </div>
              </Section>
            ) : null}

            <Section title="Reviewers">
              <ul className="bz-grants">
                {r.reviewers.map((x) => (
                  <li key={x.id}>
                    <span>
                      {x.name || x.email}
                      <small>
                        {x.user_id ? "Member" : x.email}
                        {x.verified ? "" : " · identity not verified"}
                      </small>
                    </span>
                    <span>{x.decision ? REVIEW_STATUS[x.decision] : "No answer yet"}</span>
                  </li>
                ))}
              </ul>
              <p className="hint">
                {r.policy === "all" ? "All must approve" : "One approval is enough"}
              </p>
            </Section>
            <Section title="Approval history">
              {r.history.length === 0 ? (
                <p className="hint">No decisions</p>
              ) : (
                <ul className="bz-feed">
                  {r.history.map((d) => (
                    <li key={d.id}>
                      <span>
                        <strong>{name(d.reviewer_id)}</strong>{" "}
                        {d.decision === "approved" ? "approved" : "asked for changes"}
                        {d.note ? `: ${d.note}` : ""}
                        {d.superseded_at ? " (later changed)" : ""}
                      </span>
                      <time dateTime={d.created_at}>{formatDate(d.created_at)}</time>
                    </li>
                  ))}
                </ul>
              )}
              <p className="hint">Started by {memberName(members.data, r.created_by)}.</p>
            </Section>
            {manage ? (
              <Section title="Client links">
                <Sharing org={org} target={{ kind: "review", id: r.id }} />
              </Section>
            ) : null}
            {issued ? (
              <IssuedLinks
                links={issued.links}
                onClose={() => go(org.id, "reviews", issued.next)}
              />
            ) : null}
          </Page>
        );
      }}
    </Load>
  );
}

export default function Reviews({ org, id }: SectionProps) {
  return id ? <ReviewPage key={id} org={org} reviewId={id} /> : <ReviewList org={org} />;
}
