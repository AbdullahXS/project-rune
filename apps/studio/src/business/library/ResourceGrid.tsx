import { useInfiniteQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef } from "react";
import { GridList, GridListItem } from "react-aria-components";
import type { Resource, ResourceQuery } from "../../api/endpoints.ts";
import { Button } from "../../ui/primitives.tsx";
import { endpoints, keys, unwrap } from "../query.ts";
import { Failed, formatBytes, formatDate, Loading } from "../ui.tsx";
import { Thumb } from "./thumbs.tsx";

export function useResourceSearch(orgId: string, filters: ResourceQuery) {
  return useInfiniteQuery({
    queryKey: keys.of(orgId, "resources", filters),
    queryFn: ({ pageParam }) =>
      unwrap(
        endpoints.resources.search(orgId, {
          ...filters,
          limit: 48,
          ...(pageParam && { cursor: pageParam }),
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export const describeResource = (r: Resource) =>
  [r.width && r.height ? `${r.width} × ${r.height}` : null, formatBytes(r.bytes)]
    .filter(Boolean)
    .join(" · ");

/** Keyboard: arrows move, Enter opens. The next page loads as the end comes into view. */
export function ResourceGrid({
  orgId,
  search,
  view,
  selected,
  onOpen,
  empty,
}: {
  orgId: string;
  search: ReturnType<typeof useResourceSearch>;
  view: "grid" | "list";
  selected: string | null;
  onOpen: (resource: Resource) => void;
  empty: ReactNode;
}) {
  const more = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = search;
  useEffect(() => {
    const node = more.current;
    if (!node || !hasNextPage || isFetchingNextPage || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void fetchNextPage();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const items = search.data?.pages.flatMap((p) => p.items);
  if (!items) {
    if (search.error) return <Failed error={search.error} retry={() => void search.refetch()} />;
    return <Loading />;
  }
  if (items.length === 0) return <>{empty}</>;

  return (
    <>
      <GridList
        aria-label="Files"
        className="bz-files"
        data-view={view}
        layout={view === "grid" ? "grid" : "stack"}
        items={items}
        dependencies={[view, selected]}
        onAction={(key) => {
          const found = items.find((r) => r.id === key);
          if (found) onOpen(found);
        }}
      >
        {(r) => (
          <GridListItem
            id={r.id}
            textValue={r.name}
            className="bz-file"
            data-current={selected === r.id || undefined}
          >
            <Thumb orgId={orgId} resource={r} />
            <span className="bz-file-name">{r.name}</span>
            <small>{describeResource(r)}</small>
            {view === "list" ? <small className="bz-wide">{formatDate(r.created_at)}</small> : null}
          </GridListItem>
        )}
      </GridList>
      {hasNextPage ? (
        <div className="bz-more" ref={more}>
          <Button isDisabled={isFetchingNextPage} onPress={() => void fetchNextPage()}>
            {isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        </div>
      ) : null}
    </>
  );
}
