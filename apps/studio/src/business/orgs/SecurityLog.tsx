/** Who got in, who was let in, and what left: for the owners of an organisation. */
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button } from "../../ui/primitives.tsx";
import { keys, production, unwrap } from "../query.ts";
import { Empty, Load, Section, Select } from "../ui.tsx";
import { detail, GROUPS, sentence } from "./log-words.ts";

const time = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function SecurityLog({ org }: { org: Org }) {
  const me = useSession().user?.id;
  const [group, setGroup] = useState("");
  const kinds = Object.keys(GROUPS.find((g) => g.id === group)?.kinds ?? {});
  const query = useInfiniteQuery({
    queryKey: keys.of(org.id, "security-log", group),
    queryFn: ({ pageParam }) =>
      unwrap(production.securityLog(org.id, kinds, pageParam || undefined)),
    initialPageParam: "",
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  return (
    <Section
      title="Security log"
      actions={
        <Select
          hideLabel
          label="Show"
          value={group}
          onChange={setGroup}
          options={[
            { value: "", label: "Everything" },
            ...GROUPS.map((g) => ({ value: g.id, label: g.label })),
          ]}
        />
      }
    >
      <Load query={query}>
        {({ pages }) => {
          const items = pages.flatMap((p) => p.items);
          if (items.length === 0) return <Empty title="Nothing yet" />;
          return (
            <>
              <table className="bz-table">
                <caption className="bz-sr">Security log</caption>
                <thead>
                  <tr>
                    <th scope="col">What happened</th>
                    <th scope="col">When</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((e) => (
                    <tr key={e.id}>
                      <td>
                        {sentence(e, me)}
                        {detail(e) ? <small>{detail(e)}</small> : null}
                      </td>
                      <td>
                        <time dateTime={e.created_at}>{time(e.created_at)}</time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {query.hasNextPage ? (
                <Button
                  isDisabled={query.isFetchingNextPage}
                  onPress={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? "Loading…" : "Show more"}
                </Button>
              ) : null}
            </>
          );
        }}
      </Load>
    </Section>
  );
}
