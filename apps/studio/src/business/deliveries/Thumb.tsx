/** A small picture of a delivered file; for sounds and the like, what kind it is. */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { DeliveryItem } from "../../api/production.ts";
import { keys, production, unwrap } from "../query.ts";

export function Thumb({
  orgId,
  deliveryId,
  item,
}: {
  orgId: string;
  deliveryId: string;
  item: DeliveryItem;
}) {
  const query = useQuery({
    queryKey: keys.of(orgId, "delivery", deliveryId, "preview", item.id),
    queryFn: () => unwrap(production.deliveries.preview(orgId, deliveryId, item.id)),
    enabled: item.has_preview,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!query.data) return;
    const made = URL.createObjectURL(query.data);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [query.data]);
  // The name beside it says what it is.
  return (
    <span className="bz-peek" aria-hidden>
      {url ? <img src={url} alt="" /> : item.format.toUpperCase()}
    </span>
  );
}
