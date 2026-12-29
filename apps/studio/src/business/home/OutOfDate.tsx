/** Delivered files whose design has changed since, on the home of an organisation. */
import type { Org } from "../../api/endpoints.ts";
import { useOutdated } from "../deliveries/OutOfDate.tsx";
import { Changes, sentTo } from "../deliveries/parts.tsx";
import { atLeast } from "../permissions.ts";
import { href } from "../route.ts";
import { Section } from "../ui.tsx";

export function OutOfDate({ org }: { org: Org }) {
  const query = useOutdated(org.id, "", atLeast(org.role, "viewer"));
  if (!query.data?.items.length) return null;
  const { items, total } = query.data;
  return (
    <Section
      title={`Out of date (${total})`}
      actions={
        <a className="btn" href={href(org.id, "deliveries", "outdated")}>
          Update…
        </a>
      }
    >
      <ul className="bz-grants">
        {items.slice(0, 4).map((f) => (
          <li key={f.item_id}>
            <span>
              <a href={href(org.id, "deliveries", f.delivery_id)}>{f.name}</a>
              <small>{sentTo(f)}</small>
              <Changes changes={f.changes.slice(0, 1)} />
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
