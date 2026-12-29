/** Favourites of the organisation library: a person's own, kept on this device. */
import { createOwnList, useOwnList } from "../../assets/own-list.ts";

const list = createOwnList<{ id: string }>({
  collection: "library-favourites",
  parse: (raw) =>
    typeof (raw as { id?: unknown })?.id === "string" ? { id: (raw as { id: string }).id } : null,
});

export const useFavourites = (): ReadonlySet<string> =>
  new Set(useOwnList(list).map((item) => item.value.id));

export async function setFavourite(ids: readonly string[], on: boolean): Promise<void> {
  for (const id of ids) await (on ? list.put({ id }, id) : list.remove(id));
}
