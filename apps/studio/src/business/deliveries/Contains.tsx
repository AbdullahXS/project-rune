/** What a file is made of, as recorded. An unknown licence is said to be unknown. */
import type { DeliveryItem, Material } from "../../api/production.ts";
import { formatDate } from "../ui.tsx";

export const licenceOf = (material: Material) => material.licence ?? "Licence unknown";

export function Contains({ item }: { item: DeliveryItem }) {
  if (!item.materials) return <small>Made of: not recorded</small>;
  if (item.materials.length === 0) return null;
  return (
    <details className="bz-details">
      <summary>Made of {item.materials.length}</summary>
      <ul className="bz-made" aria-label={`Made of: ${item.name}`}>
        {item.materials.map((m, n) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a list that is only read
          <li key={n}>
            {m.name}
            <small>
              {m.kind} · {licenceOf(m)}
              {m.author ? ` · ${m.author}` : ""}
              {m.source ? (
                <>
                  {" · "}
                  {m.source.startsWith("https://") ? (
                    <a href={m.source} target="_blank" rel="noreferrer">
                      Source
                    </a>
                  ) : (
                    m.source
                  )}
                </>
              ) : null}
              {m.until ? ` · until ${formatDate(`${m.until}T00:00`)}` : ""}
              {m.date ? ` · ${formatDate(m.date)}` : ""}
              {m.sha256 ? <code title={m.sha256}> {m.sha256.slice(0, 12)}</code> : null}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}
