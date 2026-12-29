/** Changed objects, each in one line: the words before and after, or what is different. */
import { changeText, type ObjectChange } from "./changes.ts";
import { clock } from "./moments.ts";
import "./viewer.css";

const SHOWN = 6;

export function ChangeList({ changes, total }: { changes: ObjectChange[]; total?: number }) {
  if (!changes.length) return null;
  const more = (total ?? changes.length) - Math.min(SHOWN, changes.length);
  return (
    <ul className="ea-changes">
      {changes.slice(0, SHOWN).map((c) => (
        <li key={`${c.composition_id ?? c.page_id}:${c.node_id}:${c.change}`}>
          {c.before || c.after ? (
            <>
              {c.composition_id && typeof c.start_ms === "number" ? (
                <span className="ea-when">{clock(c.start_ms)}</span>
              ) : null}
              {c.before ? <del>{c.before}</del> : null} {c.after ? <ins>{c.after}</ins> : null}
            </>
          ) : (
            changeText(c)
          )}
        </li>
      ))}
      {more > 0 ? <li>{more} more</li> : null}
    </ul>
  );
}
