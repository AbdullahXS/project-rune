import { useInfiniteQuery } from "@tanstack/react-query";
import { Check, Star } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import {
  Checkbox,
  Collection,
  GridLayout,
  GridList,
  GridListItem,
  GridListLoadMoreItem,
  ListLayout,
  Size,
  Virtualizer,
} from "react-aria-components";
import type { Resource, ResourceQuery } from "../../api/endpoints.ts";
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

const TILES = {
  minItemSize: new Size(140, 180),
  maxItemSize: new Size(200, 232),
  minSpace: new Size(12, 16),
  preserveAspectRatio: true,
};
const ROWS = { rowSize: 53 };

/** Keyboard: arrows move, Enter opens. The next page loads as the end comes into view. */
export function ResourceGrid({
  orgId,
  search,
  view,
  selected,
  onOpen,
  empty,
  picked,
  onPicked,
  favourites,
  only,
}: {
  orgId: string;
  search: ReturnType<typeof useResourceSearch>;
  view: "grid" | "list";
  selected: string | null;
  onOpen: (resource: Resource) => void;
  empty: ReactNode;
  /** With these, several can be selected. */
  picked?: ReadonlySet<string>;
  onPicked?: (ids: ReadonlySet<string>) => void;
  favourites?: ReadonlySet<string>;
  /** Shows only these, of what the search finds. */
  only?: ReadonlySet<string>;
}) {
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = search;

  const found = search.data?.pages.flatMap((p) => p.items);
  const items = only ? found?.filter((r) => only.has(r.id)) : found;
  // Favourites may lie on later pages: those are read until they are found.
  const waiting =
    only !== undefined && items !== undefined && items.length < only.size && hasNextPage;
  useEffect(() => {
    if (waiting && !isFetchingNextPage) void fetchNextPage();
  }, [waiting, isFetchingNextPage, fetchNextPage]);
  if (!items) {
    if (search.error) return <Failed error={search.error} retry={() => void search.refetch()} />;
    return <Loading />;
  }
  if (items.length === 0) return waiting ? <Loading /> : empty;

  // Only the rows in view are in the DOM, so a library of thousands stays quick.
  return (
    <Virtualizer
      key={view}
      layout={view === "grid" ? GridLayout : ListLayout}
      // Each layout takes its own options, which one prop type cannot express.
      layoutOptions={(view === "grid" ? TILES : ROWS) as never}
    >
      <GridList
        aria-label="Files"
        className="bz-files"
        data-view={view}
        layout={view === "grid" ? "grid" : "stack"}
        {...(onPicked && {
          selectionMode: "multiple" as const,
          selectedKeys: picked ?? new Set<string>(),
          onSelectionChange: (keys: "all" | Set<string | number>) =>
            onPicked(new Set(keys === "all" ? items.map((r) => r.id) : [...keys].map(String))),
        })}
        onAction={(key) => {
          const found = items.find((r) => r.id === key);
          if (found) onOpen(found);
        }}
      >
        <Collection items={items} dependencies={[view, selected, favourites]}>
          {(r) => (
            <GridListItem
              id={r.id}
              textValue={r.name}
              className="bz-file"
              data-current={selected === r.id || undefined}
            >
              {onPicked ? (
                <Checkbox slot="selection" className="lib-check">
                  <Check size={12} strokeWidth={3} aria-hidden />
                </Checkbox>
              ) : null}
              <Thumb orgId={orgId} resource={r} />
              <span className="bz-file-name">
                {r.name}
                {favourites?.has(r.id) ? (
                  <Star size={12} fill="currentColor" aria-label="Favourite" />
                ) : null}
              </span>
              <small>{describeResource(r)}</small>
              {view === "list" ? (
                <small className="bz-wide">{formatDate(r.created_at)}</small>
              ) : null}
            </GridListItem>
          )}
        </Collection>
        {hasNextPage ? (
          <GridListLoadMoreItem
            isLoading={isFetchingNextPage}
            onLoadMore={() => void fetchNextPage()}
          >
            <span className="hint">Loading more…</span>
          </GridListLoadMoreItem>
        ) : null}
      </GridList>
    </Virtualizer>
  );
}
