/** Where a click on a notice outside Rune leads: marked as read, then on to what it is about. */
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Button } from "../../ui/primitives.tsx";
import { ApiFailure, endpoints, keys, queryClient, unwrap } from "../query.ts";
import { go, href } from "../route.ts";
import { Empty, Failed, Loading, Page } from "../ui.tsx";
import { notificationTarget } from "./Notifications.tsx";

export function NoticeArrive({ id }: { id: string }) {
  const { data, error, refetch } = useQuery({
    queryKey: [...keys.notifications, id],
    queryFn: () => unwrap(endpoints.notifications.read(id)),
  });
  useEffect(() => {
    if (!data) return;
    void queryClient.invalidateQueries({ queryKey: keys.notifications, exact: true });
    // In place of this address, so that Back does not come through here again.
    window.location.replace(href(...(notificationTarget(data) ?? [])));
  }, [data]);

  const gone =
    error instanceof ApiFailure && ["not_found", "validation"].includes(error.error.kind);
  return (
    <Page title="Notice">
      {gone ? (
        <Empty
          title="This notice isn't here"
          action={<Button onPress={() => go()}>Go to my organisation</Button>}
        >
          It was deleted, or it was for another account.
        </Empty>
      ) : error ? (
        <Failed error={error} retry={() => void refetch()} />
      ) : (
        <Loading label="Opening…" />
      )}
    </Page>
  );
}
