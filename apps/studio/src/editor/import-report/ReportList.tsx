/** What an import kept, changed and dropped, with a way to the elements where there is one. */
import { Button } from "../../ui/primitives.tsx";
import "./import-report.css";

export interface ReportEntry {
  text: string;
  onShow?: (() => void) | undefined;
}

export function ReportList({
  kept,
  changed,
  dropped,
}: {
  kept: readonly ReportEntry[];
  changed: readonly ReportEntry[];
  dropped: readonly ReportEntry[];
}) {
  const groups = [
    ["Kept", kept],
    ["Changed", changed],
    ["Dropped", dropped],
  ] as const;
  return (
    <div className="ir">
      {groups.map(([name, entries]) =>
        entries.length ? (
          <section key={name} aria-label={name}>
            <h3>{name}</h3>
            <ul>
              {entries.map((entry) => (
                <li key={entry.text}>
                  <span>{entry.text}</span>
                  {entry.onShow ? (
                    <Button aria-label={`Show ${entry.text}`} onPress={entry.onShow}>
                      Show
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
